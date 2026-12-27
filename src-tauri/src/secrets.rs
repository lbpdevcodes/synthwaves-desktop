use keyring::v1::{Entry, Error as KeyringError};
use synthwaves_core::{Error, Secrets, Session};

/// Not the Swift app's service: signing in here never disturbs it.
const SERVICE: &str = "fm.synthwaves.desktop";
const NAME: &str = "session";

/// Keychain on macOS, Credential Manager on Windows, Secret Service on Linux.
pub struct SystemSecrets {
    service: &'static str,
}

impl Default for SystemSecrets {
    fn default() -> Self {
        Self { service: SERVICE }
    }
}

impl SystemSecrets {
    fn entry(&self) -> Result<Entry, Error> {
        Entry::new(self.service, NAME).map_err(|_| Error::PasswordStore)
    }
}

impl Secrets for SystemSecrets {
    fn read(&self) -> Result<Option<Session>, Error> {
        match self.entry()?.get_password() {
            Ok(session) => Ok(Some(Session::new(session))),
            Err(KeyringError::NoEntry) => Ok(None),
            Err(_) => Err(Error::PasswordStore),
        }
    }

    fn write(&self, session: &Session) -> Result<(), Error> {
        self.entry()?
            .set_password(session.reveal())
            .map_err(|_| Error::PasswordStore)
    }

    fn delete(&self) -> Result<(), Error> {
        match self.entry()?.delete_credential() {
            Ok(()) | Err(KeyringError::NoEntry) => Ok(()),
            Err(_) => Err(Error::PasswordStore),
        }
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use std::process::Command;

    use super::*;

    /// Whether another program finds it, as the next launch has to.
    fn is_in_the_keychain(service: &str) -> bool {
        let found = Command::new("security")
            .args(["find-generic-password", "-s", service, "-a", NAME])
            .output();
        found.expect("security runs").status.success()
    }

    #[test]
    #[ignore = "writes to the person's own keychain: run it with `--ignored`"]
    fn a_session_outlives_the_program_until_it_is_deleted() {
        let secrets = SystemSecrets {
            service: "fm.synthwaves.desktop.test",
        };
        secrets.write(&Session::new("not-a-session")).unwrap();
        assert!(is_in_the_keychain(secrets.service));
        assert_eq!(secrets.read().unwrap(), Some(Session::new("not-a-session")));

        secrets.delete().unwrap();
        assert!(!is_in_the_keychain(secrets.service));
        assert_eq!(secrets.read().unwrap(), None);
    }
}
