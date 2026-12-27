//! A song's file on its way to storage: whole, or in parts when it is too
//! large for one request.

use std::collections::BTreeMap;
use std::num::NonZeroU64;
use std::time::Duration;

use serde::Deserialize;
use serde_json::{Value, json};
use tokio::time::sleep;
use url::Url;

use crate::client::keeps_files;
use crate::song_file::{SongFile, checksum_of};
use crate::storage::{Put, Storage};
use crate::{Error, SignIn, Synthwaves};

/// A file in storage that the library doesn't have yet, by the name the server signed.
#[derive(Clone, Debug)]
pub(crate) struct Stored(pub(crate) String);

pub(crate) type Sent<'a> = dyn Fn(u64) + Send + Sync + 'a;

/// One song on its way, to the server the person was signed in to when it left.
pub(crate) struct Sending<'a> {
    pub site: &'a Synthwaves,
    pub sign_in: SignIn,
    pub storage: &'a dyn Storage,
    pub song: &'a SongFile,
    /// Told how much of the file has gone.
    pub sent: &'a Sent<'a>,
}

/// Where some bytes may go, once and for a while.
#[derive(Deserialize)]
struct Link {
    url: Url,
    headers: BTreeMap<String, String>,
}

#[derive(Deserialize)]
struct Whole {
    signed_id: String,
    direct_upload: Link,
}

#[derive(Deserialize)]
struct Started {
    signed_id: String,
    upload_id: String,
    part_size: NonZeroU64,
}

#[derive(Clone, Copy)]
struct Part {
    number: u64,
    from: u64,
    size: u64,
}

const PARTED: &str = "multipart_upload";
const TRIES: u32 = 3;

impl Sending<'_> {
    pub async fn whole(&self) -> Result<Stored, Error> {
        let Whole {
            signed_id,
            direct_upload,
        } = self
            .site
            .import(&self.sign_in, "direct_uploads", self.described())
            .await?;
        self.put(direct_upload, 0, self.song.size).await?;
        Ok(Stored(signed_id))
    }

    /// Stopped halfway, the parts stay in storage, which clears an unfinished
    /// upload away after a week.
    pub async fn in_parts(&self) -> Result<Stored, Error> {
        let started: Started = self.site.import(&self.sign_in, PARTED, self.described()).await?;
        if let Err(error) = self.join(&started).await {
            // Why it failed matters more than whether this worked.
            let _ = self.throw_away(&started).await;
            return Err(error);
        }
        Ok(Stored(started.signed_id))
    }

    fn described(&self) -> Value {
        json!({
            "filename": self.song.name,
            "byte_size": self.song.size,
            "checksum": self.song.checksum,
            "content_type": self.song.content_type,
        })
    }

    async fn join(&self, started: &Started) -> Result<(), Error> {
        let mut parts = Vec::new();
        for part in split(self.song.size, started.part_size) {
            let tag = self.persist(started, part).await?;
            parts.push(json!({ "part_number": part.number, "etag": tag }));
        }
        let all = json!({ "signed_id": started.signed_id, "upload_id": started.upload_id, "parts": parts });
        let _: Value = self
            .site
            .import(&self.sign_in, &format!("{PARTED}/completion"), all)
            .await?;
        Ok(())
    }

    /// A dropped line costs one part, not the file. It goes again by a new link.
    async fn persist(&self, started: &Started, part: Part) -> Result<String, Error> {
        let mut tried = 1;
        loop {
            match self.send(started, part).await {
                Err(Error::Offline | Error::Refused { .. }) if tried < TRIES => {
                    sleep(Duration::from_secs(tried.into())).await;
                    tried += 1;
                }
                settled => return settled,
            }
        }
    }

    async fn send(&self, started: &Started, part: Part) -> Result<String, Error> {
        let path = self.song.path.clone();
        let checksum = tokio::task::spawn_blocking(move || checksum_of(&path, part.from, part.size))
            .await
            .map_err(|_| Error::FileGone)??;
        let wanted = json!({
            "signed_id": started.signed_id,
            "upload_id": started.upload_id,
            "part_number": part.number,
            "byte_size": part.size,
            "checksum": checksum,
        });
        let link = self
            .site
            .import(&self.sign_in, &format!("{PARTED}/parts"), wanted)
            .await?;
        // Without its tag, a part can't be joined.
        self.put(link, part.from, part.size).await?.ok_or(Error::Unreadable)
    }

    async fn put(&self, Link { url, headers }: Link, from: u64, size: u64) -> Result<Option<String>, Error> {
        if !keeps_files(&self.sign_in.home, &url) {
            return Err(Error::Unreadable);
        }
        let put = Put {
            url,
            headers: headers.into_iter().collect(),
            path: self.song.path.clone(),
            from,
            size,
        };
        self.storage.put(put, &|sent| (self.sent)(from + sent)).await
    }

    async fn throw_away(&self, started: &Started) -> Result<(), Error> {
        let mut at = self.sign_in.home.at(&format!("/api/import/{PARTED}"))?;
        at.query_pairs_mut()
            .append_pair("signed_id", &started.signed_id)
            .append_pair("upload_id", &started.upload_id);
        self.site.throw_away(&self.sign_in, at).await
    }
}

fn split(size: u64, part_size: NonZeroU64) -> impl Iterator<Item = Part> {
    let most = part_size.get();
    (0..size.div_ceil(most)).map(move |at| Part {
        number: at + 1,
        from: at * most,
        size: most.min(size - at * most),
    })
}
