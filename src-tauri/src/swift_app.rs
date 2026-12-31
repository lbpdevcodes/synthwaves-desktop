//! What the Swift app left on an iPhone or iPad, which this app replaces under the same bundle id:
//! its downloads, its entries in the Keychain, and its caches.

use std::path::PathBuf;

use security_framework::base::Error as KeychainError;
use security_framework::item::{ItemClass, ItemSearchOptions, SearchResult};
use synthwaves_core::{Home, OldDownloads};
use tauri::{AppHandle, Manager};

const SERVER: &str = "fm.synthwaves.serverURL";
/// The account's password there is another one than this app signs in with.
const PASSWORDS: [&str; 4] = [
    "fm.synthwaves.email",
    "fm.synthwaves.password",
    "fm.synthwaves.apiClientID",
    "fm.synthwaves.apiSecretKey",
];
/// Where nearly everybody's library is. A phone set up from a backup can have the songs, and not
/// the Keychain that said where they came from.
const FIRST_HOME: &str = "https://synthwaves.fm";
/// The system's own cache of requests. An early version sent the password through it.
const REQUESTS: [&str; 4] = ["Cache.db", "Cache.db-shm", "Cache.db-wal", "fsCachedData"];

const NOT_THERE: i32 = -25300;

/// Its downloads, if any are still where it kept them. Everything else it left is cleared away, and
/// its server's address once no song needs it.
pub fn take_over(app: &AppHandle) -> Option<OldDownloads> {
    PASSWORDS.iter().for_each(|entry| forget(entry));
    clear_caches(app);
    let folder = app.path().document_dir().ok()?.join("Downloads");
    if !folder.join("downloads.json").exists() {
        forget(SERVER);
        return None;
    }
    // Kept from us for now, it may be there at the next launch, and the songs wait until then.
    let server = server().ok()?;
    let home: Home = server.as_deref().unwrap_or(FIRST_HOME).parse().ok()?;
    Some(OldDownloads::new(folder, home))
}

/// Its entries name a service and no account.
fn entry(service: &str) -> ItemSearchOptions {
    let mut entry = ItemSearchOptions::new();
    entry.class(ItemClass::generic_password()).service(service);
    entry
}

fn server() -> Result<Option<String>, KeychainError> {
    match entry(SERVER).load_data(true).search() {
        Ok(found) => Ok(found.into_iter().find_map(|one| match one {
            SearchResult::Data(text) => String::from_utf8(text).ok(),
            _ => None,
        })),
        Err(error) if error.code() == NOT_THERE => Ok(None),
        Err(error) => Err(error),
    }
}

/// Best effort: mostly it is gone already, and it is tried at every launch.
fn forget(service: &str) {
    let _ = entry(service).delete();
}

fn clear_caches(app: &AppHandle) {
    let Ok(caches) = app.path().cache_dir() else {
        return;
    };
    let requests = caches.join(&app.config().identifier);
    let places = REQUESTS.map(|name| requests.join(name));
    for place in places.into_iter().chain([caches.join("ImageCache")]) {
        remove(place);
    }
}

fn remove(place: PathBuf) {
    // Best effort, as above.
    let _ = if place.is_dir() {
        std::fs::remove_dir_all(place)
    } else {
        std::fs::remove_file(place)
    };
}
