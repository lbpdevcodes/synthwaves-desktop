use std::collections::BTreeMap;
use std::sync::Arc;

use serde::Deserialize;
use serde::de::DeserializeOwned;
use tokio::sync::Mutex;
use url::Url;

use crate::http::{Body, Http, Method, Pass, Request, Response};
use crate::session::Kept;
use crate::song_file::SongFile;
use crate::storage::{Put, Storage};
use crate::token::Issued;
use crate::{Error, Home, Secrets, Session, SignIn, Token};

/// A write to the library.
#[derive(Clone, Debug, PartialEq)]
pub enum Change {
    Put(Option<serde_json::Value>),
    Post(serde_json::Value),
    Delete,
}

/// What streams from storage.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Media {
    Song(i64),
    Video(i64),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Picture {
    pub content_type: String,
    pub bytes: Vec<u8>,
}

/// A file in storage that the library doesn't have yet, by the name the server signed.
#[derive(Clone, Debug)]
pub(crate) struct Stored(String);

/// R2, whoever's account and whichever bucket: each server has its own.
const STORAGE: &str = ".r2.cloudflarestorage.com";
/// What a synthwaves server calls itself, whatever its address.
const KIND: &str = "synthwaves.fm";
const COOKIE: &str = "session_id";
/// What the page may edit. The rest of `/api/v1` hands out secrets.
const EDITABLE: [&str; 5] = ["albums", "artists", "playlists", "taggings", "tracks"];

/// An address the page may ask for.
enum Address {
    /// `/web/…`, which takes the session.
    Library(Url),
    /// `/api/v1/…`, which takes a token.
    Editing(Url),
}

/// What the server knows the person by when it makes a token.
#[derive(Deserialize)]
struct Credentials {
    email: String,
    subsonic_password: String,
}

/// Where a file may go, once and within five minutes.
#[derive(Deserialize)]
struct Link {
    signed_id: String,
    direct_upload: DirectUpload,
}

#[derive(Deserialize)]
struct DirectUpload {
    url: Url,
    headers: BTreeMap<String, String>,
}

#[derive(Deserialize)]
struct Filed {
    created: bool,
}

#[derive(Deserialize)]
struct Minted {
    token: Token,
}

/// What a server says it is to anybody who asks.
#[derive(Deserialize)]
struct Ping {
    #[serde(rename = "subsonic-response")]
    response: Named,
}

#[derive(Deserialize)]
struct Named {
    #[serde(rename = "type")]
    kind: String,
}

/// A synthwaves server, as the person signed in on this computer.
pub struct Synthwaves {
    http: Arc<dyn Http>,
    kept: Kept,
    issued: Mutex<Option<Issued>>,
}

impl Synthwaves {
    pub fn new(http: Arc<dyn Http>, secrets: Arc<dyn Secrets>) -> Self {
        Self {
            http,
            kept: Kept::new(secrets),
            issued: Mutex::new(None),
        }
    }

    /// The server the person is signed in to, if any.
    pub fn signed_in(&self) -> Result<Option<Home>, Error> {
        Ok(self.kept.sign_in()?.map(|SignIn { home, .. }| home))
    }

    /// Signs in to the server at this address, as somebody typed it, and gives
    /// back which one that is.
    pub async fn sign_in(&self, server: &str, email: &str, password: &str) -> Result<Home, Error> {
        let home: Home = server.parse()?;
        self.check(&home).await?;
        let form = Body::Form(vec![
            ("email_address", email.to_owned()),
            ("password", password.to_owned()),
        ]);
        let answer = self
            .send(Method::Post, home.at("/session")?, Pass::Nobody, form)
            .await?;
        match answer.status {
            200..=399 => {}
            422 => return Err(Error::WrongPassword),
            429 => return Err(Error::TooManyTries),
            status => return Err(Error::Refused { status }),
        }
        let session = answer.cookie(COOKIE).map(Session::new).ok_or(Error::Unreadable)?;
        self.kept.keep(SignIn::new(home.clone(), session))?;
        Ok(home)
    }

    /// Whether a synthwaves server answers there, asked before a password is
    /// sent. A redirect isn't followed, so the address has to be its own.
    async fn check(&self, home: &Home) -> Result<(), Error> {
        let at = home.at("/rest/ping.view?f=json")?;
        let answer = self.send(Method::Get, at, Pass::Nobody, Body::Empty).await?;
        match answer.status {
            200 => {}
            status @ 500.. => return Err(Error::Refused { status }),
            _ => return Err(Error::NotAServer),
        }
        let ping: Ping = serde_json::from_slice(&answer.body).map_err(|_| Error::NotAServer)?;
        if ping.response.kind == KIND {
            Ok(())
        } else {
            Err(Error::NotAServer)
        }
    }

    /// Signs out here whatever happens. An error says the server may still
    /// know the session.
    pub async fn sign_out(&self) -> Result<(), Error> {
        let Some(sign_in) = self.kept.sign_in()? else {
            return Ok(());
        };
        self.kept.forget(&sign_in)?;
        let answer = self
            .send(
                Method::Delete,
                sign_in.home.at("/session")?,
                Pass::Session(sign_in.session),
                Body::Empty,
            )
            .await?;
        match answer.status {
            200..=399 => Ok(()),
            status => Err(Error::Refused { status }),
        }
    }

    /// Reads from the library, or what a thing in it looks like to an editor.
    pub async fn read(&self, path: &str) -> Result<serde_json::Value, Error> {
        let answer = self.ask(Method::Get, path, Body::Empty).await?;
        serde_json::from_slice(&answer.body).map_err(|_| Error::Unreadable)
    }

    /// Gives back what the server says of the change, or null.
    pub async fn change(&self, change: Change, path: &str) -> Result<serde_json::Value, Error> {
        let (method, body) = match change {
            Change::Put(json) => (Method::Put, json.map_or(Body::Empty, Body::Json)),
            Change::Post(json) => (Method::Post, Body::Json(json)),
            Change::Delete => (Method::Delete, Body::Empty),
        };
        let answer = self.ask(method, path, body).await?;
        // It is done by now, so an answer that can't be read is no failure.
        Ok(serde_json::from_slice(&answer.body).unwrap_or_default())
    }

    /// The server judges the picture by its bytes, so they go without a type.
    pub async fn set_cover(&self, album: i64, bytes: Vec<u8>) -> Result<serde_json::Value, Error> {
        let picture = Body::File {
            field: "cover_image",
            bytes,
        };
        let answer = self
            .ask(Method::Put, &format!("/api/v1/albums/{album}/cover"), picture)
            .await?;
        Ok(serde_json::from_slice(&answer.body).unwrap_or_default())
    }

    pub(crate) async fn store(
        &self,
        storage: &dyn Storage,
        song: &SongFile,
        sent: &(dyn Fn(u64) + Send + Sync),
    ) -> Result<Stored, Error> {
        let wanted = serde_json::json!({
            "filename": song.name,
            "byte_size": song.size,
            "checksum": song.checksum,
            "content_type": song.content_type,
        });
        let sign_in = self.sign_in_kept()?;
        let Link {
            signed_id,
            direct_upload: DirectUpload { url, headers },
        } = self.import(&sign_in, "direct_uploads", wanted).await?;
        if !keeps_files(&sign_in.home, &url) {
            return Err(Error::Unreadable);
        }
        let put = Put {
            url,
            headers: headers.into_iter().collect(),
            path: song.path.clone(),
            size: song.size,
        };
        storage.put(put, sent).await?;
        Ok(Stored(signed_id))
    }

    /// Says whether it is new. A song the library has, with its audio, stays as it is there.
    pub(crate) async fn file(&self, song: &SongFile, Stored(signed_id): &Stored) -> Result<bool, Error> {
        let mut details = song.details.clone();
        details.insert("signed_blob_id".into(), signed_id.as_str().into());
        let Filed { created } = self.import(&self.sign_in_kept()?, "tracks", details.into()).await?;
        Ok(created)
    }

    /// The import's own addresses, which the page can't ask for.
    async fn import<T: DeserializeOwned>(
        &self,
        sign_in: &SignIn,
        what: &str,
        body: serde_json::Value,
    ) -> Result<T, Error> {
        let to = Address::Editing(sign_in.home.at(&format!("/api/import/{what}"))?);
        let answer = self.ask_at(sign_in, to, Method::Post, Body::Json(body)).await?;
        serde_json::from_slice(&answer.body).map_err(|_| Error::Unreadable)
    }

    /// Where a song or video plays from: a link to its file in storage, which
    /// works for a while without the session.
    pub async fn stream(&self, media: Media) -> Result<Url, Error> {
        let path = match media {
            Media::Song(id) => format!("/web/tracks/{id}/audio"),
            Media::Video(id) => format!("/web/videos/{id}/file"),
        };
        let sign_in = self.sign_in_kept()?;
        let answer = self.ask_as(&sign_in, Method::Get, &path, Body::Empty).await?;
        answer
            .header("location")
            .and_then(|place| Url::parse(place).ok())
            .filter(|place| keeps_files(&sign_in.home, place))
            .ok_or(Error::Unreadable)
    }

    pub async fn cover(&self, id: i64) -> Result<Picture, Error> {
        let answer = self.ask(Method::Get, &format!("/web/covers/{id}"), Body::Empty).await?;
        let content_type = answer
            .header("content-type")
            .filter(|kind| is_drawable(kind))
            .ok_or(Error::Unreadable)?
            .to_owned();
        Ok(Picture {
            content_type,
            bytes: answer.body,
        })
    }

    pub async fn subtitles(&self, video: i64, id: i64) -> Result<String, Error> {
        let path = format!("/web/videos/{video}/subtitles/{id}");
        let answer = self.ask(Method::Get, &path, Body::Empty).await?;
        String::from_utf8(answer.body).map_err(|_| Error::Unreadable)
    }

    fn sign_in_kept(&self) -> Result<SignIn, Error> {
        self.kept.sign_in()?.ok_or(Error::SignedOut)
    }

    /// Asks something as the person signed in.
    async fn ask(&self, method: Method, path: &str, body: Body) -> Result<Response, Error> {
        self.ask_as(&self.sign_in_kept()?, method, path, body).await
    }

    async fn ask_as(&self, sign_in: &SignIn, method: Method, path: &str, body: Body) -> Result<Response, Error> {
        self.ask_at(sign_in, address(&sign_in.home, path)?, method, body).await
    }

    async fn ask_at(&self, sign_in: &SignIn, to: Address, method: Method, body: Body) -> Result<Response, Error> {
        let answer = match to {
            Address::Library(url) => self.ask_library(method, url, sign_in, body).await?,
            Address::Editing(url) => self.ask_to_edit(method, url, sign_in, body).await?,
        };
        match answer.status {
            200..=399 => Ok(answer),
            404 => Err(Error::NotFound),
            422 => Err(refusal(&answer.body).unwrap_or(Error::Refused { status: 422 })),
            status => Err(Error::Refused { status }),
        }
    }

    async fn ask_library(&self, method: Method, url: Url, sign_in: &SignIn, body: Body) -> Result<Response, Error> {
        let pass = Pass::Session(sign_in.session.clone());
        let answer = self.send(method, url, pass, body).await?;
        if answer.status == 401 {
            self.kept.forget(sign_in)?;
            return Err(Error::SignedOut);
        }
        Ok(answer)
    }

    /// A 401 here says the token ran out, not the sign-in, so it is asked once
    /// more with a new one.
    async fn ask_to_edit(&self, method: Method, url: Url, sign_in: &SignIn, body: Body) -> Result<Response, Error> {
        let token = self.token(sign_in, None).await?;
        let answer = self
            .send(method, url.clone(), Pass::Token(token.clone()), body.clone())
            .await?;
        if answer.status != 401 {
            return Ok(answer);
        }
        let token = self.token(sign_in, Some(&token)).await?;
        self.send(method, url, Pass::Token(token), body).await
    }

    /// The token this sign-in has, or a new one. The lock is held while one is
    /// made, so edits at once share it: the server makes ten in three minutes.
    async fn token(&self, sign_in: &SignIn, refused: Option<&Token>) -> Result<Token, Error> {
        let mut issued = self.issued.lock().await;
        if let Some(Issued { to, token }) = &*issued
            && to == sign_in
            && Some(token) != refused
        {
            return Ok(token.clone());
        }
        *issued = None;
        let token = self.mint(sign_in).await?;
        *issued = Some(Issued {
            to: sign_in.clone(),
            token: token.clone(),
        });
        Ok(token)
    }

    async fn mint(&self, sign_in: &SignIn) -> Result<Token, Error> {
        let at = sign_in.home.at("/api/v1/native/credentials")?;
        let answer = self
            .send(Method::Get, at, Pass::Session(sign_in.session.clone()), Body::Empty)
            .await?;
        let known: Credentials = match answer.status {
            200 => serde_json::from_slice(&answer.body).map_err(|_| Error::Unreadable)?,
            // Sent to the login page: the server no longer knows the session.
            302 | 401 => {
                self.kept.forget(sign_in)?;
                return Err(Error::SignedOut);
            }
            status => return Err(Error::Refused { status }),
        };
        let body = Body::Json(serde_json::json!({
            "email": known.email,
            "subsonic_password": known.subsonic_password,
        }));
        let at = sign_in.home.at("/api/v1/auth/native_token")?;
        let answer = self.send(Method::Post, at, Pass::Nobody, body).await?;
        match answer.status {
            200 => serde_json::from_slice(&answer.body)
                .map(|Minted { token }| token)
                .map_err(|_| Error::Unreadable),
            429 => Err(Error::TooManyTries),
            status => Err(Error::Refused { status }),
        }
    }

    async fn send(&self, method: Method, url: Url, pass: Pass, body: Body) -> Result<Response, Error> {
        self.http
            .send(Request {
                method,
                url,
                pass,
                body,
            })
            .await
    }
}

/// The session and the token go only here, so the address is checked after it
/// is joined, when dots and other hosts have shown themselves.
fn address(home: &Home, path: &str) -> Result<Address, Error> {
    let url = home.at(path)?;
    let ours = path.starts_with('/') && home.has(&url);
    let parts: Vec<_> = url.path().split('/').skip(1).collect();
    match parts[..] {
        ["web", _, ..] if ours => Ok(Address::Library(url)),
        ["api", "v1", what, ..] if ours && EDITABLE.contains(&what) => Ok(Address::Editing(url)),
        _ => Err(Error::NotTheLibrary),
    }
}

/// A server hands out links to its files on its own address, or in R2.
fn keeps_files(home: &Home, place: &Url) -> bool {
    home.has(place) || is_storage(place)
}

fn is_storage(place: &Url) -> bool {
    place.scheme() == "https" && place.host_str().is_some_and(|host| host.ends_with(STORAGE))
}

/// The words of an edit turned down: `errors`, a list, or `error`.
fn refusal(body: &[u8]) -> Option<Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Said {
        Several { errors: Vec<String> },
        One { error: String },
    }
    let why = match serde_json::from_slice(body).ok()? {
        Said::Several { errors } => errors.join(". "),
        Said::One { error } => error,
    };
    Some(Error::Invalid { why })
}

/// An SVG can carry a script, so it is not drawn.
fn is_drawable(content_type: &str) -> bool {
    content_type.starts_with("image/") && !content_type.starts_with("image/svg")
}
