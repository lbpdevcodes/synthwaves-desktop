//! synthwaves.fm for macOS, Windows, Linux, iPhone and iPad: the window, the
//! menu and the password store around `synthwaves-core`.
#![forbid(unsafe_code)]
#![cfg_attr(not(test), warn(clippy::unwrap_used))]

mod commands;
mod covers;
mod downloads;
#[cfg(desktop)]
mod menu;
mod secrets;
#[cfg(target_os = "ios")]
mod swift_app;
#[cfg(desktop)]
mod updates;
mod uploads;

use std::sync::Arc;

use synthwaves_core::Synthwaves;
use synthwaves_core::http::Network;
use tauri::Manager;

/// The one the whole app shares. Tauri finds it by its exact type, and a wrong one only shows
/// when the app runs, so every file asks for it by this name.
pub type Site = Arc<Synthwaves>;

/// What only a computer has: one copy running at a time, updates of our own, a
/// window with a place to remember, and files dropped on it.
#[cfg(desktop)]
fn builder() -> tauri::Builder<tauri::Wry> {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                // Best effort: the window may be closing.
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .on_window_event(uploads::on_window_event)
}

#[cfg(mobile)]
fn builder() -> tauri::Builder<tauri::Wry> {
    tauri::Builder::default().on_window_event(|window, event| {
        if matches!(event, tauri::WindowEvent::Resumed) {
            go_on(window.app_handle());
        }
    })
}

/// The system lets nothing run while the app is away, unless music plays, and cuts what was on its
/// way.
#[cfg(mobile)]
fn go_on(app: &tauri::AppHandle) {
    let kept = app.state::<downloads::Kept>().inner().clone();
    let uploads = app.state::<Arc<synthwaves_core::Uploads>>().inner().clone();
    tauri::async_runtime::spawn(async move {
        uploads.woke();
        uploads.run().await;
    });
    tauri::async_runtime::spawn(async move {
        // Signed out, there is nothing to go on with.
        if kept.woke().is_ok() {
            kept.run().await;
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    builder()
        .plugin(tauri_plugin_dialog::init())
        .register_asynchronous_uri_scheme_protocol(covers::SCHEME, covers::serve)
        .setup(|app| {
            let network = Arc::new(Network::new()?);
            let site: Site = Arc::new(Synthwaves::new(network, Arc::new(secrets::SystemSecrets::default())));
            app.manage(uploads::new(app.handle(), site.clone())?);
            app.manage(downloads::new(app.handle(), site.clone())?);
            app.manage(site);
            app.manage(covers::Shown::default());
            #[cfg(target_os = "ios")]
            uploads::sweep(app.handle());
            #[cfg(desktop)]
            {
                app.manage(updates::Updates::default());
                menu::install(app)?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::change,
            commands::read,
            commands::set_cover,
            commands::sign_in,
            commands::sign_out,
            commands::signed_in,
            commands::stream,
            commands::subtitles,
            downloads::download,
            downloads::download_again,
            downloads::downloaded,
            downloads::downloads,
            downloads::remove_downloads,
            downloads::revise_downloads,
            downloads::stop_downloads,
            #[cfg(desktop)]
            updates::restart_to_update,
            #[cfg(desktop)]
            updates::update,
            uploads::choose_uploads,
            uploads::clear_uploads,
            uploads::stop_uploads,
            uploads::upload_again,
            uploads::uploads,
        ])
        .run(tauri::generate_context!())
        .expect("the app starts");
}
