//! A pretend server and password store.
#![allow(dead_code, reason = "each test file uses its own part")]

use std::collections::VecDeque;
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use synthwaves_core::http::{Body, Http, Method, Pass, Request, Response};
use synthwaves_core::{Error, Secrets, Session, Synthwaves};
use url::Url;

#[derive(Default)]
pub struct Server {
    answers: Mutex<VecDeque<Result<Response, Error>>>,
    asked: Mutex<Vec<Asked>>,
}

/// What a request said, written down for a test to look at.
#[derive(Clone, Debug, PartialEq)]
pub struct Asked {
    pub method: Method,
    pub url: String,
    /// "session …", "token …" or nothing.
    pub pass: String,
    pub body: String,
}

impl Server {
    pub fn answers(&self, status: u16, headers: &[(&str, &str)], body: &str) {
        self.answers.lock().unwrap().push_back(Ok(Response {
            status,
            headers: headers.iter().map(|(n, v)| ((*n).into(), (*v).into())).collect(),
            body: body.into(),
        }));
    }

    pub fn is_unreachable(&self) {
        self.answers.lock().unwrap().push_back(Err(Error::Offline));
    }

    pub fn asked(&self) -> Vec<Asked> {
        self.asked.lock().unwrap().clone()
    }
}

#[async_trait]
impl Http for Server {
    async fn send(&self, request: Request) -> Result<Response, Error> {
        self.asked.lock().unwrap().push(Asked {
            method: request.method,
            url: request.url.into(),
            pass: match request.pass {
                Pass::Nobody => String::new(),
                Pass::Session(session) => format!("session {}", session.reveal()),
                Pass::Token(token) => format!("token {}", token.reveal()),
            },
            body: match request.body {
                Body::Empty => String::new(),
                Body::Form(fields) => fields
                    .iter()
                    .map(|(n, v)| format!("{n}={v}"))
                    .collect::<Vec<_>>()
                    .join("&"),
                Body::Json(json) => json.to_string(),
                Body::File { field, bytes } => format!("{field}: {}", String::from_utf8_lossy(&bytes)),
            },
        });
        let answer = self.answers.lock().unwrap().pop_front();
        // As on a network, others get their turn before the answer comes.
        tokio::task::yield_now().await;
        answer.expect("a request nobody expected")
    }
}

#[derive(Default)]
pub struct Store(pub Mutex<Option<Session>>);

impl Store {
    pub fn kept(&self) -> Option<String> {
        self.0
            .lock()
            .unwrap()
            .as_ref()
            .map(|session| session.reveal().to_owned())
    }
}

impl Secrets for Store {
    fn read(&self) -> Result<Option<Session>, Error> {
        Ok(self.0.lock().unwrap().clone())
    }
    fn write(&self, session: &Session) -> Result<(), Error> {
        *self.0.lock().unwrap() = Some(session.clone());
        Ok(())
    }
    fn delete(&self) -> Result<(), Error> {
        *self.0.lock().unwrap() = None;
        Ok(())
    }
}

pub struct World {
    pub server: Arc<Server>,
    pub store: Arc<Store>,
    pub app: Synthwaves,
}

/// The app as it opens, with this session kept from last time.
pub fn opened_with(session: Option<&str>) -> World {
    let server = Arc::new(Server::default());
    let store = Arc::new(Store(Mutex::new(session.map(Session::new))));
    let home = Url::parse("https://synthwaves.test").unwrap();
    let app = Synthwaves::new(home, server.clone(), store.clone());
    World { server, store, app }
}
