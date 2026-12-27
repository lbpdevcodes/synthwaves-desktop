use std::fmt;
use std::str::FromStr;

use url::{Host, Url};

use crate::Error;

/// The server a library lives on: its scheme, host and port, and nothing after.
/// A password may be sent to it, so it speaks HTTPS unless it is this computer.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Home(Url);

impl Home {
    pub(crate) fn at(&self, path: &str) -> Result<Url, Error> {
        self.0.join(path).map_err(|_| Error::NotTheLibrary)
    }

    /// Whether this address is on the server.
    pub(crate) fn has(&self, place: &Url) -> bool {
        place.origin() == self.0.origin()
    }
}

/// Reads an address as people type it: often a bare name, or a page's address
/// copied from a browser.
impl FromStr for Home {
    type Err = Error;

    fn from_str(typed: &str) -> Result<Self, Error> {
        let typed = typed.trim();
        let bare = !typed.contains("://");
        let whole = if bare {
            format!("https://{typed}")
        } else {
            typed.to_owned()
        };
        let mut url = Url::parse(&whole).map_err(|_| Error::NotAnAddress)?;
        let here = is_this_computer(&url);
        // `https://synthwaves.fm@evil.test` leads to evil.test.
        let disguised = !url.username().is_empty() || url.password().is_some();
        let safe = url.scheme() == "https" || (url.scheme() == "http" && here);
        if disguised || !safe {
            return Err(Error::NotAnAddress);
        }
        if bare && here {
            url = Url::parse(&format!("http://{typed}")).map_err(|_| Error::NotAnAddress)?;
        }
        url.set_path("/");
        url.set_query(None);
        url.set_fragment(None);
        Ok(Self(url))
    }
}

impl fmt::Display for Home {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0.origin().ascii_serialization())
    }
}

fn is_this_computer(url: &Url) -> bool {
    match url.host() {
        Some(Host::Domain(name)) => name == "localhost",
        Some(Host::Ipv4(address)) => address.is_loopback(),
        Some(Host::Ipv6(address)) => address.is_loopback(),
        None => false,
    }
}
