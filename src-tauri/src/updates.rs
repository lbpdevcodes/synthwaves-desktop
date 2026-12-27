//! Newer versions of the app, by way of Tauri's updater. One is fetched at once,
//! refused unless it was signed with our key for the version it says, and put in
//! only when somebody asks.

use std::io::ErrorKind;
use std::sync::Arc;
use std::time::Duration;

use serde::Serialize;
use tauri::async_runtime::{Mutex, spawn_blocking};
use tauri::{AppHandle, State};
use tauri_plugin_updater::{Error, Update, UpdaterExt};

/// How long the server may say nothing, before or during a download.
const PATIENCE: Duration = Duration::from_secs(60);

/// A newer version, here and checked.
struct Fetched {
    update: Update,
    package: Vec<u8>,
}

/// Held while one is fetched, so that a second look waits for the first and
/// nothing is fetched twice.
#[derive(Default)]
pub struct Updates(Mutex<Option<Arc<Fetched>>>);

/// Why there is no update, as the page has to act on it.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "kind")]
pub enum Trouble {
    #[serde(rename = "update_failed")]
    Failed,
    /// A Mac runs an app that is still in its disk image, or was only downloaded,
    /// from a place nothing can be written to.
    #[serde(rename = "update_needs_moving")]
    NeedsMoving,
}

impl From<Error> for Trouble {
    fn from(error: Error) -> Self {
        match error {
            Error::Io(error) if error.kind() == ErrorKind::ReadOnlyFilesystem => Self::NeedsMoving,
            Error::TempDirNotOnSameMountPoint => Self::NeedsMoving,
            _ => Self::Failed,
        }
    }
}

/// Fetches a newer version, if there is one, and says which.
#[tauri::command]
pub async fn update(app: AppHandle, updates: State<'_, Updates>) -> Result<Option<String>, Trouble> {
    // A build under development has nothing made to replace it.
    if tauri::is_dev() {
        return Ok(None);
    }
    let mut fetched = updates.0.lock().await;
    if let Some(fetched) = fetched.as_ref() {
        return Ok(Some(fetched.update.version.clone()));
    }
    let updater = app
        .updater_builder()
        .configure_client(|client| client.connect_timeout(PATIENCE).read_timeout(PATIENCE))
        .build()?;
    let Some(update) = updater.check().await? else {
        return Ok(None);
    };
    let package = update.download(|_, _| {}, || {}).await?;
    let version = update.version.clone();
    *fetched = Some(Arc::new(Fetched { update, package }));
    Ok(Some(version))
}

/// Puts the fetched version in and opens the app again. On Windows the installer
/// ends the app and opens the new one itself.
#[tauri::command]
pub async fn restart_to_update(app: AppHandle, updates: State<'_, Updates>) -> Result<(), Trouble> {
    let fetched = updates.0.lock().await.clone().ok_or(Trouble::Failed)?;
    spawn_blocking(move || fetched.update.install(&fetched.package))
        .await
        .map_err(|_| Trouble::Failed)??;
    app.request_restart();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_app_run_from_where_nothing_can_be_written_has_to_be_moved_first() {
        let read_only = Error::Io(ErrorKind::ReadOnlyFilesystem.into());
        assert_eq!(Trouble::from(read_only), Trouble::NeedsMoving);
    }

    #[test]
    fn the_page_is_told_the_kind_of_trouble() {
        let refused = serde_json::to_value(Trouble::from(Error::MissingSignedVersion));
        assert_eq!(refused.unwrap(), serde_json::json!({"kind": "update_failed"}));
    }
}
