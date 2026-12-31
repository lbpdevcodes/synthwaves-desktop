#[cfg(desktop)]
use keyring::v1::{Entry, Error as KeyringError};
#[cfg(target_os = "ios")]
use keyring_core::{Entry, Error as KeyringError};
use synthwaves_core::{Error, Secrets, SignIn};

/// Not the Swift app's service: signing in here never disturbs it.
const SERVICE: &str = "fm.synthwaves.desktop";
const NAME: &str = "session";

/// Keychain on macOS, Credential Manager on Windows, Secret Service on Linux.
/// The iPhone and iPad have one of their own.
pub struct SystemSecrets {
    service: &'static str,
}

impl Default for SystemSecrets {
    fn default() -> Self {
        Self { service: SERVICE }
    }
}

impl SystemSecrets {
    #[cfg(desktop)]
    fn entry(&self) -> Result<Entry, Error> {
        Entry::new(self.service, NAME).map_err(|_| Error::PasswordStore)
    }

    /// Music plays on while the phone is locked, and a session renewed then has to be kept.
    #[cfg(target_os = "ios")]
    fn entry(&self) -> Result<Entry, Error> {
        use apple_native_keyring_store::protected::{AccessPolicy, Cred};

        let policy = AccessPolicy::AfterFirstUnlockThisDeviceOnly;
        Cred::build(self.service, NAME, policy, None, false).map_err(|_| Error::PasswordStore)
    }
}

impl Secrets for SystemSecrets {
    fn read(&self) -> Result<Option<SignIn>, Error> {
        match self.entry()?.get_password() {
            Ok(kept) => Ok(SignIn::from_secret(&kept)),
            Err(KeyringError::NoEntry) => Ok(None),
            Err(_) => Err(Error::PasswordStore),
        }
    }

    fn write(&self, sign_in: &SignIn) -> Result<(), Error> {
        self.entry()?
            .set_password(&sign_in.to_secret())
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

    use synthwaves_core::Session;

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
    fn a_sign_in_outlives_the_program_until_it_is_deleted() {
        let secrets = SystemSecrets {
            service: "fm.synthwaves.desktop.test",
        };
        let sign_in = SignIn::new("music.example.com".parse().unwrap(), Session::new("not-a-session"));
        secrets.write(&sign_in).unwrap();
        assert!(is_in_the_keychain(secrets.service));
        assert_eq!(secrets.read().unwrap(), Some(sign_in));

        secrets.delete().unwrap();
        assert!(!is_in_the_keychain(secrets.service));
        assert_eq!(secrets.read().unwrap(), None);
    }
}
