//! A pretend server and password store.
#![allow(dead_code, reason = "each test file uses its own part")]

use std::collections::VecDeque;
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use synthwaves_core::http::{Body, Http, Method, Pass, Request, Response};
use synthwaves_core::storage::{Put, Storage};
use synthwaves_core::{Error, Secrets, Session, SignIn, Synthwaves};
use tokio::sync::Notify;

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

    /// What a synthwaves server says when nobody has signed in.
    pub fn is_synthwaves(&self) {
        let failed = r#"{"subsonic-response":{"status":"failed","type":"synthwaves.fm","error":{"code":40}}}"#;
        self.answers(200, &[], failed);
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

/// Holds one entry of text, as a real password store does.
#[derive(Default)]
pub struct Store(pub Mutex<Option<String>>);

impl Store {
    pub fn kept(&self) -> Option<String> {
        self.0.lock().unwrap().clone()
    }
}

impl Secrets for Store {
    fn read(&self) -> Result<Option<SignIn>, Error> {
        Ok(self.kept().as_deref().and_then(SignIn::from_secret))
    }
    fn write(&self, sign_in: &SignIn) -> Result<(), Error> {
        *self.0.lock().unwrap() = Some(sign_in.to_secret());
        Ok(())
    }
    fn delete(&self) -> Result<(), Error> {
        *self.0.lock().unwrap() = None;
        Ok(())
    }
}

/// The entry of somebody signed in to this server.
pub fn entry(home: &str, session: &str) -> String {
    SignIn::new(home.parse().unwrap(), Session::new(session)).to_secret()
}

pub struct World {
    pub server: Arc<Server>,
    pub store: Arc<Store>,
    pub app: Arc<Synthwaves>,
}

/// The app as it opens, signed in to synthwaves.test with this session.
pub fn opened_with(session: Option<&str>) -> World {
    opened_with_entry(session.map(|session| entry("https://synthwaves.test", session)))
}

/// The app as it opens, with this in the password store.
pub fn opened_with_entry(entry: Option<String>) -> World {
    let server = Arc::new(Server::default());
    let store = Arc::new(Store(Mutex::new(entry)));
    let app = Arc::new(Synthwaves::new(server.clone(), store.clone()));
    World { server, store, app }
}

/// Pretend storage. It takes a file in two halves.
#[derive(Default)]
pub struct Shelf {
    puts: Mutex<Vec<Put>>,
    refusals: Mutex<u32>,
    silent: Mutex<bool>,
    held: Mutex<bool>,
    reached: Notify,
    go_on: Notify,
}

impl Shelf {
    pub fn puts(&self) -> Vec<Put> {
        self.puts.lock().unwrap().clone()
    }

    /// Drops the line on the next so many files.
    pub fn drops(&self, times: u32) {
        *self.refusals.lock().unwrap() = times;
    }

    pub fn never_answers(&self) {
        *self.silent.lock().unwrap() = true;
    }

    /// Keeps the next file on its way until `lets_go`.
    pub fn holds(&self) {
        *self.held.lock().unwrap() = true;
    }

    pub fn lets_go(&self) {
        self.go_on.notify_one();
    }

    /// Waits for a file to be on its way.
    pub async fn reached(&self) {
        self.reached.notified().await;
    }
}

#[async_trait]
impl Storage for Shelf {
    async fn put(&self, put: Put, sent: &(dyn Fn(u64) + Send + Sync)) -> Result<Option<String>, Error> {
        let tag = format!("\"tag-{}\"", put.from);
        let size = put.size;
        self.puts.lock().unwrap().push(put);
        self.reached.notify_one();
        if *self.silent.lock().unwrap() {
            std::future::pending::<()>().await;
        }
        if std::mem::take(&mut *self.held.lock().unwrap()) {
            self.go_on.notified().await;
        }
        {
            let mut refusals = self.refusals.lock().unwrap();
            if *refusals > 0 {
                *refusals -= 1;
                return Err(Error::Offline);
            }
        }
        sent(size / 2);
        sent(size);
        Ok(Some(tag))
    }
}
