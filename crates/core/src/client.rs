use std::sync::Arc;

use serde::Deserialize;
use tokio::sync::Mutex;
use url::Url;

use crate::http::{Body, Http, Method, Pass, Request, Response};
use crate::session::Kept;
use crate::token::Issued;
use crate::{Error, Secrets, Session, Token};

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

/// Our own account in R2, whichever bucket. `tauri.conf.json` names it too.
const STORAGE: &str = ".91ca54d7850d252a697743ed85f8491b.r2.cloudflarestorage.com";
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

#[derive(Deserialize)]
struct Minted {
    token: Token,
}

/// synthwaves.fm, as the person signed in on this computer.
pub struct Synthwaves {
    home: Url,
    http: Arc<dyn Http>,
    kept: Kept,
    issued: Mutex<Option<Issued>>,
}

impl Synthwaves {
    pub fn new(home: Url, http: Arc<dyn Http>, secrets: Arc<dyn Secrets>) -> Self {
        Self {
            home,
            http,
            kept: Kept::new(secrets),
            issued: Mutex::new(None),
        }
    }

    pub fn signed_in(&self) -> Result<bool, Error> {
        Ok(self.kept.session()?.is_some())
    }

    pub async fn sign_in(&self, email: &str, password: &str) -> Result<(), Error> {
        let form = Body::Form(vec![
            ("email_address", email.to_owned()),
            ("password", password.to_owned()),
        ]);
        let answer = self
            .send(Method::Post, self.at("/session")?, Pass::Nobody, form)
            .await?;
        match answer.status {
            200..=399 => {}
            422 => return Err(Error::WrongPassword),
            429 => return Err(Error::TooManyTries),
            status => return Err(Error::Refused { status }),
        }
        let session = answer.cookie(COOKIE).map(Session::new).ok_or(Error::Unreadable)?;
        self.kept.keep(session)
    }

    /// Signs out here whatever happens. An error says the server may still
    /// know the session.
    pub async fn sign_out(&self) -> Result<(), Error> {
        let Some(session) = self.kept.session()? else {
            return Ok(());
        };
        self.kept.forget(&session)?;
        let answer = self
            .send(
                Method::Delete,
                self.at("/session")?,
                Pass::Session(session),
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

    /// Where a song or video plays from: a link to its file in storage, which
    /// works for a while without the session.
    pub async fn stream(&self, media: Media) -> Result<Url, Error> {
        let path = match media {
            Media::Song(id) => format!("/web/tracks/{id}/audio"),
            Media::Video(id) => format!("/web/videos/{id}/file"),
        };
        let answer = self.ask(Method::Get, &path, Body::Empty).await?;
        answer
            .header("location")
            .and_then(|place| Url::parse(place).ok())
            .filter(is_storage)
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

    /// Asks something as the person signed in.
    async fn ask(&self, method: Method, path: &str, body: Body) -> Result<Response, Error> {
        let address = self.address(path)?;
        let session = self.kept.session()?.ok_or(Error::SignedOut)?;
        let answer = match address {
            Address::Library(url) => self.ask_library(method, url, session, body).await?,
            Address::Editing(url) => self.ask_to_edit(method, url, &session, body).await?,
        };
        match answer.status {
            200..=399 => Ok(answer),
            404 => Err(Error::NotFound),
            422 => Err(refusal(&answer.body).unwrap_or(Error::Refused { status: 422 })),
            status => Err(Error::Refused { status }),
        }
    }

    async fn ask_library(&self, method: Method, url: Url, session: Session, body: Body) -> Result<Response, Error> {
        let answer = self.send(method, url, Pass::Session(session.clone()), body).await?;
        if answer.status == 401 {
            self.kept.forget(&session)?;
            return Err(Error::SignedOut);
        }
        Ok(answer)
    }

    /// A 401 here says the token ran out, not the sign-in, so it is asked once
    /// more with a new one.
    async fn ask_to_edit(&self, method: Method, url: Url, session: &Session, body: Body) -> Result<Response, Error> {
        let token = self.token(session, None).await?;
        let answer = self
            .send(method, url.clone(), Pass::Token(token.clone()), body.clone())
            .await?;
        if answer.status != 401 {
            return Ok(answer);
        }
        let token = self.token(session, Some(&token)).await?;
        self.send(method, url, Pass::Token(token), body).await
    }

    /// The token this session has, or a new one. The lock is held while one is
    /// made, so edits at once share it: the server makes ten in three minutes.
    async fn token(&self, session: &Session, refused: Option<&Token>) -> Result<Token, Error> {
        let mut issued = self.issued.lock().await;
        if let Some(Issued { to, token }) = &*issued
            && to == session
            && Some(token) != refused
        {
            return Ok(token.clone());
        }
        *issued = None;
        let token = self.mint(session).await?;
        *issued = Some(Issued {
            to: session.clone(),
            token: token.clone(),
        });
        Ok(token)
    }

    async fn mint(&self, session: &Session) -> Result<Token, Error> {
        let at = self.at("/api/v1/native/credentials")?;
        let answer = self
            .send(Method::Get, at, Pass::Session(session.clone()), Body::Empty)
            .await?;
        let known: Credentials = match answer.status {
            200 => serde_json::from_slice(&answer.body).map_err(|_| Error::Unreadable)?,
            // Sent to the login page: the server no longer knows the session.
            302 | 401 => {
                self.kept.forget(session)?;
                return Err(Error::SignedOut);
            }
            status => return Err(Error::Refused { status }),
        };
        let body = Body::Json(serde_json::json!({
            "email": known.email,
            "subsonic_password": known.subsonic_password,
        }));
        let at = self.at("/api/v1/auth/native_token")?;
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

    /// The session and the token go only here, so the address is checked after
    /// it is joined, when dots and other hosts have shown themselves.
    fn address(&self, path: &str) -> Result<Address, Error> {
        let url = self.at(path)?;
        let ours = path.starts_with('/') && url.origin() == self.home.origin();
        let parts: Vec<_> = url.path().split('/').skip(1).collect();
        match parts[..] {
            ["web", _, ..] if ours => Ok(Address::Library(url)),
            ["api", "v1", what, ..] if ours && EDITABLE.contains(&what) => Ok(Address::Editing(url)),
            _ => Err(Error::NotTheLibrary),
        }
    }

    fn at(&self, path: &str) -> Result<Url, Error> {
        self.home.join(path).map_err(|_| Error::NotTheLibrary)
    }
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
