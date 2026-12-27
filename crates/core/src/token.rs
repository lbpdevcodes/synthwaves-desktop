use std::fmt;

use serde::Deserialize;

use crate::Session;

/// What the editing routes ask for. The server makes one that lasts an hour.
/// Like a session, it cannot be printed by accident.
#[derive(Clone, PartialEq, Eq, Deserialize)]
#[serde(transparent)]
pub struct Token(String);

impl Token {
    pub fn new(value: impl Into<String>) -> Self {
        Self(value.into())
    }

    pub fn reveal(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for Token {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Token(hidden)")
    }
}

/// The token in use and the session it was made for. Never written down.
pub(crate) struct Issued {
    pub(crate) to: Session,
    pub(crate) token: Token,
}
