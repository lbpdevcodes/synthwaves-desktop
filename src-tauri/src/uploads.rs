//! Music on its way in: the file chooser, files dropped on the window, and
//! what the page hears of them. The page never learns where a file is.

use std::path::PathBuf;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use synthwaves_core::storage::Bucket;
use synthwaves_core::{Error, Upload, Uploads, music_endings, music_in};
use tauri::async_runtime::{spawn, spawn_blocking};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
#[cfg(desktop)]
use tauri::{DragDropEvent, Window, WindowEvent};
use tauri_plugin_dialog::{DialogExt, FilePath};

use crate::Site;

#[derive(Clone, Serialize)]
struct News<'a> {
    going: bool,
    uploads: &'a [Upload],
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum What {
    Files,
    Folders,
}

pub fn new(app: &AppHandle, site: Site) -> Result<Arc<Uploads>, Error> {
    let app = app.clone();
    let storage = Arc::new(Bucket::new()?);
    let uploads = Uploads::new(site, storage, move |going, uploads| {
        tell(&app, "uploads", News { going, uploads });
    });
    // The chooser on iOS hands over copies.
    #[cfg(target_os = "ios")]
    let uploads = uploads.of_copies();
    Ok(Arc::new(uploads))
}

/// iOS keeps the chooser's copies here. No upload outlives the app, so what the last one left has
/// no use any more.
#[cfg(target_os = "ios")]
pub fn sweep(app: &AppHandle) {
    let inbox = format!("{}-Inbox", app.config().identifier);
    // Best effort: mostly there is nothing.
    let _ = std::fs::remove_dir_all(std::env::temp_dir().join(inbox));
}

/// A window that is gone hears nothing.
fn tell(app: &AppHandle, event: &str, news: impl Serialize + Clone) {
    let _ = app.emit_to("main", event, news);
}

fn take(app: &AppHandle, places: Vec<PathBuf>) {
    let app = app.clone();
    spawn(async move {
        // A big folder takes a while to look through.
        let found = spawn_blocking(move || music_in(places)).await.unwrap_or_default();
        if found.is_empty() {
            return tell(&app, "no_music", ());
        }
        let uploads = app.state::<Arc<Uploads>>();
        uploads.add(found);
        uploads.run().await;
    });
}

/// Nobody can upload before they sign in, so the window takes no files then.
#[cfg(desktop)]
pub fn on_window_event(window: &Window, event: &WindowEvent) {
    let WindowEvent::DragDrop(drag) = event else {
        return;
    };
    let app = window.app_handle();
    if !matches!(app.state::<Site>().signed_in(), Ok(Some(_))) {
        return;
    }
    match drag {
        DragDropEvent::Enter { .. } => tell(app, "dropping", true),
        DragDropEvent::Leave => tell(app, "dropping", false),
        DragDropEvent::Drop { paths, .. } => {
            tell(app, "dropping", false);
            take(app, paths.clone());
        }
        _ => {}
    }
}

#[tauri::command]
pub async fn choose_uploads(window: WebviewWindow, what: What) {
    let app = window.app_handle().clone();
    let chooser = app.dialog().file();
    #[cfg(desktop)]
    let chooser = chooser.set_parent(&window);
    // Each is deleted afterwards, so it must never be the person's own file.
    #[cfg(target_os = "ios")]
    let chooser = chooser.set_file_access_mode(tauri_plugin_dialog::FileAccessMode::Copy);
    let chosen = move |chosen: Option<Vec<FilePath>>| {
        if let Some(chosen) = chosen {
            let places = chosen.into_iter().filter_map(|place| place.into_path().ok()).collect();
            take(&app, places);
        }
    };
    match what {
        What::Files => chooser.add_filter("Music", &music_endings()).pick_files(chosen),
        #[cfg(desktop)]
        What::Folders => chooser.pick_folders(chosen),
        // iOS has no folder chooser here, and the page doesn't offer one.
        #[cfg(mobile)]
        What::Folders => {}
    }
}

#[tauri::command]
pub async fn uploads(uploads: State<'_, Arc<Uploads>>) -> Result<Vec<Upload>, Error> {
    Ok(uploads.all())
}

#[tauri::command]
pub async fn upload_again(uploads: State<'_, Arc<Uploads>>) -> Result<(), Error> {
    uploads.retry();
    let uploads = uploads.inner().clone();
    spawn(async move { uploads.run().await });
    Ok(())
}

#[tauri::command]
pub async fn stop_uploads(uploads: State<'_, Arc<Uploads>>) -> Result<(), Error> {
    uploads.stop();
    Ok(())
}

/// Closing the panel: those still waiting are given up too.
#[tauri::command]
pub async fn clear_uploads(uploads: State<'_, Arc<Uploads>>) -> Result<(), Error> {
    uploads.forget();
    Ok(())
}
