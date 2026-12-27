//! Where files are kept. A file goes there straight from the disk, by a link the
//! server signs, and with nothing that says who sends it.

use std::io::SeekFrom;
use std::path::{Path, PathBuf};
use std::time::Duration;

use async_trait::async_trait;
use futures_util::stream;
use tokio::fs::File;
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};
use tokio::sync::watch;
use tokio::time::timeout;
use url::Url;

use crate::Error;

/// A file, or a stretch of one, and where it goes.
#[derive(Clone, Debug)]
pub struct Put {
    pub url: Url,
    /// Signed with the link, so they go as they are.
    pub headers: Vec<(String, String)>,
    pub path: PathBuf,
    /// Where in the file it starts.
    pub from: u64,
    pub size: u64,
}

#[async_trait]
pub trait Storage: Send + Sync {
    /// Says how many bytes have gone, as they go. Gives back the tag storage
    /// knows them by, which joins a part to the others.
    async fn put(&self, put: Put, sent: &(dyn Fn(u64) + Send + Sync)) -> Result<Option<String>, Error>;
}

/// What came of a file.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Got {
    pub size: u64,
    pub content_type: Option<String>,
}

#[async_trait]
pub trait Source: Send + Sync {
    /// Writes the whole file there. Says how much has come, and of how much
    /// when that is known.
    async fn get(&self, from: Url, to: &Path, came: &(dyn Fn(u64, Option<u64>) + Send + Sync)) -> Result<Got, Error>;
}

/// A long file may take an hour. Only this long without a byte moving, or
/// without an answer once they all have, is a dead line.
const SILENCE: Duration = Duration::from_secs(120);
const PIECE: u64 = 1 << 16;

/// The real storage.
pub struct Bucket(reqwest::Client);

impl Bucket {
    pub fn new() -> Result<Self, Error> {
        reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(15))
            .build()
            .map(Self)
            .map_err(|_| Error::Unreadable)
    }
}

#[async_trait]
impl Storage for Bucket {
    async fn put(&self, put: Put, sent: &(dyn Fn(u64) + Send + Sync)) -> Result<Option<String>, Error> {
        let mut file = File::open(&put.path).await.map_err(|_| Error::FileGone)?;
        file.seek(SeekFrom::Start(put.from))
            .await
            .map_err(|_| Error::FileGone)?;
        let (tell, mut told) = watch::channel(0);
        // The length is part of what was signed, so the file never goes in chunks.
        let mut call = self.0.put(put.url).header("content-length", put.size);
        for (name, value) in put.headers {
            call = call.header(name, value);
        }
        let mut answer = std::pin::pin!(call.body(pieces(file, put.size, tell)).send());
        let mut all_gone = false;
        let answer = loop {
            tokio::select! {
                answer = &mut answer => break answer.map_err(|_| Error::Offline)?,
                moved = timeout(SILENCE, told.changed()), if !all_gone => match moved {
                    Ok(Ok(())) => sent(*told.borrow_and_update()),
                    Ok(Err(_)) => all_gone = true,
                    Err(_) => return Err(Error::Offline),
                },
                () = tokio::time::sleep(SILENCE), if all_gone => return Err(Error::Offline),
            }
        };
        match answer.status().as_u16() {
            200..=299 => {
                sent(put.size);
                let tag = answer.headers().get("etag");
                Ok(tag.and_then(|tag| tag.to_str().ok()).map(str::to_owned))
            }
            status => Err(Error::Refused { status }),
        }
    }
}

#[async_trait]
impl Source for Bucket {
    async fn get(&self, from: Url, to: &Path, came: &(dyn Fn(u64, Option<u64>) + Send + Sync)) -> Result<Got, Error> {
        let asked = timeout(SILENCE, self.0.get(from).send()).await;
        let mut answer = asked.map_err(|_| Error::Offline)?.map_err(|_| Error::Offline)?;
        match answer.status().as_u16() {
            200 => {}
            404 => return Err(Error::NotFound),
            status => return Err(Error::Refused { status }),
        }
        let content_type = answer.headers().get("content-type");
        let content_type = content_type.and_then(|kind| kind.to_str().ok()).map(str::to_owned);
        let all = answer.content_length();
        let mut file = File::create(to).await.map_err(|_| Error::NoRoom)?;
        let mut size = 0;
        loop {
            let piece = timeout(SILENCE, answer.chunk()).await.map_err(|_| Error::Offline)?;
            let Some(piece) = piece.map_err(|_| Error::Offline)? else {
                break;
            };
            file.write_all(&piece).await.map_err(|_| Error::NoRoom)?;
            size += piece.len() as u64;
            came(size, all);
        }
        file.sync_all().await.map_err(|_| Error::NoRoom)?;
        // A line cut short is an error already, unless nobody said how much there was.
        if all.is_some_and(|all| all != size) {
            return Err(Error::Offline);
        }
        Ok(Got { size, content_type })
    }
}

fn pieces(file: File, size: u64, tell: watch::Sender<u64>) -> reqwest::Body {
    let start = (file.take(size), 0, tell);
    reqwest::Body::wrap_stream(stream::try_unfold(start, |(mut file, gone, tell)| async move {
        let mut piece = Vec::new();
        let read = (&mut file).take(PIECE).read_to_end(&mut piece).await? as u64;
        if read == 0 {
            return Ok::<_, std::io::Error>(None);
        }
        // Nobody listening means the upload was stopped.
        let _ = tell.send(gone + read);
        Ok(Some((piece, (file, gone + read, tell))))
    }))
}
