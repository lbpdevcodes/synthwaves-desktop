use std::fmt;

use serde::Serialize;

/// What went wrong, as the page has to act on it. Never holds a password or a
/// session.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Error {
    /// What was typed is no address a password may be sent to.
    NotAnAddress,
    /// Something else answers there, or sends the app elsewhere.
    NotAServer,
    WrongPassword,
    TooManyTries,
    /// No session, or the server no longer knows it.
    SignedOut,
    Offline,
    NotFound,
    /// The server turned an edit down, and says why.
    Invalid {
        why: String,
    },
    /// The server answered with a status nobody expected here.
    Refused {
        status: u16,
    },
    /// An answer this build cannot read.
    Unreadable,
    /// The page asked for an address that is not the library's.
    NotTheLibrary,
    /// A file that went away between being chosen and being sent.
    FileGone,
    /// A file the system won't let the app read.
    FileLocked,
    /// A file with no music in it that this app can read.
    NotMusic,
    /// A download that couldn't be written: the disk is full, or may not be written to.
    NoRoom,
    /// The system's password store said no.
    PasswordStore,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{self:?}")
    }
}

impl std::error::Error for Error {}
