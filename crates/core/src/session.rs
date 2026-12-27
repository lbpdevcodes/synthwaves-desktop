use std::fmt;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use serde::{Deserialize, Serialize};

use crate::{Error, Home};

/// The `session_id` cookie's value, which acts as the person. It cannot be
/// printed by accident; `reveal` marks the few places that need it.
#[derive(Clone, PartialEq, Eq)]
pub struct Session(String);

impl Session {
    pub fn new(value: impl Into<String>) -> Self {
        Self(value.into())
    }

    pub fn reveal(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for Session {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Session(hidden)")
    }
}

/// Before the app could sign in to any other server, only a session was kept.
const FIRST_HOME: &str = "https://synthwaves.fm";

/// A session and the server that gave it. They are kept and read as one, so a
/// session can't be sent to another server.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SignIn {
    pub(crate) home: Home,
    pub(crate) session: Session,
}

/// A sign-in as the password store holds it.
#[derive(Serialize, Deserialize)]
struct Entry {
    server: String,
    session: String,
}

impl SignIn {
    pub fn new(home: Home, session: Session) -> Self {
        Self { home, session }
    }

    /// The text to keep in a password store. It acts as the person.
    pub fn to_secret(&self) -> String {
        let entry = Entry {
            server: self.home.to_string(),
            session: self.session.reveal().to_owned(),
        };
        serde_json::json!(entry).to_string()
    }

    /// Reads what a password store kept. Text that names no usable server is
    /// nobody's sign-in. A cookie's value never holds a brace.
    pub fn from_secret(kept: &str) -> Option<Self> {
        if !kept.starts_with('{') {
            return Some(Self::new(FIRST_HOME.parse().ok()?, Session::new(kept)));
        }
        let entry: Entry = serde_json::from_str(kept).ok()?;
        Some(Self::new(entry.server.parse().ok()?, Session::new(entry.session)))
    }
}

/// Where a sign-in is kept between launches: the system's password store.
pub trait Secrets: Send + Sync {
    fn read(&self) -> Result<Option<SignIn>, Error>;
    fn write(&self, sign_in: &SignIn) -> Result<(), Error>;
    fn delete(&self) -> Result<(), Error>;
}

/// The sign-in, read from the password store once: the system may ask the
/// person each time.
pub(crate) struct Kept {
    secrets: Arc<dyn Secrets>,
    known: Mutex<Known>,
}

enum Known {
    NotYet,
    Is(Option<SignIn>),
}

impl Kept {
    pub(crate) fn new(secrets: Arc<dyn Secrets>) -> Self {
        Self {
            secrets,
            known: Mutex::new(Known::NotYet),
        }
    }

    pub(crate) fn sign_in(&self) -> Result<Option<SignIn>, Error> {
        let mut known = self.known();
        if let Known::Is(sign_in) = &*known {
            return Ok(sign_in.clone());
        }
        let sign_in = self.secrets.read()?;
        *known = Known::Is(sign_in.clone());
        Ok(sign_in)
    }

    pub(crate) fn keep(&self, sign_in: SignIn) -> Result<(), Error> {
        let mut known = self.known();
        self.secrets.write(&sign_in)?;
        *known = Known::Is(Some(sign_in));
        Ok(())
    }

    /// Forgets this sign-in, unless another took its place meanwhile.
    pub(crate) fn forget(&self, ended: &SignIn) -> Result<(), Error> {
        let mut known = self.known();
        if !matches!(&*known, Known::Is(Some(sign_in)) if sign_in == ended) {
            return Ok(());
        }
        *known = Known::Is(None);
        self.secrets.delete()
    }

    fn known(&self) -> MutexGuard<'_, Known> {
        self.known.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
