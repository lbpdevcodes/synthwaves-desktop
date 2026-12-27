use std::fmt;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use crate::Error;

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

/// Where a session is kept between launches: the system's password store.
pub trait Secrets: Send + Sync {
    fn read(&self) -> Result<Option<Session>, Error>;
    fn write(&self, session: &Session) -> Result<(), Error>;
    fn delete(&self) -> Result<(), Error>;
}

/// The session, read from the password store once: the system may ask the
/// person each time.
pub(crate) struct Kept {
    secrets: Arc<dyn Secrets>,
    known: Mutex<Known>,
}

enum Known {
    NotYet,
    Is(Option<Session>),
}

impl Kept {
    pub(crate) fn new(secrets: Arc<dyn Secrets>) -> Self {
        Self {
            secrets,
            known: Mutex::new(Known::NotYet),
        }
    }

    pub(crate) fn session(&self) -> Result<Option<Session>, Error> {
        let mut known = self.known();
        if let Known::Is(session) = &*known {
            return Ok(session.clone());
        }
        let session = self.secrets.read()?;
        *known = Known::Is(session.clone());
        Ok(session)
    }

    pub(crate) fn keep(&self, session: Session) -> Result<(), Error> {
        let mut known = self.known();
        self.secrets.write(&session)?;
        *known = Known::Is(Some(session));
        Ok(())
    }

    /// Forgets this session, unless another took its place meanwhile.
    pub(crate) fn forget(&self, ended: &Session) -> Result<(), Error> {
        let mut known = self.known();
        if !matches!(&*known, Known::Is(Some(session)) if session == ended) {
            return Ok(());
        }
        *known = Known::Is(None);
        self.secrets.delete()
    }

    fn known(&self) -> MutexGuard<'_, Known> {
        self.known.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
