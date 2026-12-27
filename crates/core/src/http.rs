//! The one thing the core needs from a network, and the real one.

use std::fmt;
use std::time::Duration;

use async_trait::async_trait;
use url::{Url, form_urlencoded};

use crate::{Error, Session, Token};

#[derive(Debug)]
pub struct Request {
    pub method: Method,
    pub url: Url,
    pub pass: Pass,
    pub body: Body,
}

/// Who asks. The library takes the session and the editing routes a token, and
/// no request carries both.
#[derive(Clone, Debug)]
pub enum Pass {
    Nobody,
    Session(Session),
    Token(Token),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Method {
    Get,
    Post,
    Put,
    Delete,
}

#[derive(Clone)]
pub enum Body {
    Empty,
    Form(Vec<(&'static str, String)>),
    Json(serde_json::Value),
    /// A file, as the one field of a form.
    File {
        field: &'static str,
        bytes: Vec<u8>,
    },
}

/// A form holds a password, so a body is never printed.
impl fmt::Debug for Body {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Body(hidden)")
    }
}

#[derive(Clone, Debug)]
pub struct Response {
    pub status: u16,
    /// Names in lower case. A name can come more than once.
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl Response {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(named, _)| named == name)
            .map(|(_, value)| value.as_str())
    }

    /// The value of a cookie the server sets here.
    pub fn cookie(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .filter(|(named, _)| named == "set-cookie")
            .filter_map(|(_, cookie)| cookie.split(';').next()?.split_once('='))
            .find(|(named, value)| *named == name && !value.is_empty())
            .map(|(_, value)| value)
    }
}

/// Sends one request and never follows a redirect: where a redirect leads is
/// often the answer.
#[async_trait]
pub trait Http: Send + Sync {
    async fn send(&self, request: Request) -> Result<Response, Error>;
}

/// How long a silent server is waited for.
const PATIENCE: Duration = Duration::from_secs(30);

/// The real network.
pub struct Network(reqwest::Client);

impl Network {
    pub fn new() -> Result<Self, Error> {
        reqwest::Client::builder()
            .user_agent("SynthwavesDesktop")
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(15))
            .read_timeout(PATIENCE)
            .build()
            .map(Self)
            .map_err(|_| Error::Unreadable)
    }

    fn written(&self, request: Request) -> reqwest::RequestBuilder {
        // The server refuses a write that does not say it comes from its own pages.
        let origin = request.url.origin().ascii_serialization();
        let mut call = match request.method {
            Method::Get => self.0.get(request.url),
            Method::Post => self.0.post(request.url).header("origin", origin),
            Method::Put => self.0.put(request.url).header("origin", origin),
            Method::Delete => self.0.delete(request.url).header("origin", origin),
        };
        call = match &request.pass {
            Pass::Nobody => call,
            Pass::Session(session) => call.header("cookie", format!("session_id={}", session.reveal())),
            Pass::Token(token) => call.header("authorization", format!("Bearer {}", token.reveal())),
        };
        match request.body {
            Body::Empty => call,
            Body::Json(json) => call.header("content-type", "application/json").body(json.to_string()),
            Body::File { field, bytes } => {
                // The server takes a part for a file only when it has a name.
                let part = reqwest::multipart::Part::bytes(bytes).file_name("cover");
                call.multipart(reqwest::multipart::Form::new().part(field, part))
            }
            Body::Form(fields) => call.header("content-type", "application/x-www-form-urlencoded").body(
                form_urlencoded::Serializer::new(String::new())
                    .extend_pairs(fields)
                    .finish(),
            ),
        }
    }
}

#[async_trait]
impl Http for Network {
    async fn send(&self, request: Request) -> Result<Response, Error> {
        let answer = self.written(request).send().await.map_err(|_| Error::Offline)?;
        let status = answer.status().as_u16();
        let headers = answer
            .headers()
            .iter()
            .filter_map(|(name, value)| Some((name.as_str().to_owned(), value.to_str().ok()?.to_owned())))
            .collect();
        let body = answer.bytes().await.map_err(|_| Error::Offline)?.to_vec();
        Ok(Response { status, headers, body })
    }
}
