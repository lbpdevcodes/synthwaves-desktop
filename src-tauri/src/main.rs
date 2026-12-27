//! synthwaves.fm for macOS, Windows and Linux: the window, the menu and the
//! password store around `synthwaves-core`.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#![forbid(unsafe_code)]
#![cfg_attr(not(test), warn(clippy::unwrap_used))]

mod commands;
mod covers;
mod downloads;
mod menu;
mod secrets;
mod updates;
mod uploads;

use std::sync::Arc;

use synthwaves_core::Synthwaves;
use synthwaves_core::http::Network;
use tauri::Manager;

/// The one the whole app shares. Tauri finds it by its exact type, and a wrong one only shows
/// when the app runs, so every file asks for it by this name.
pub type Site = Arc<Synthwaves>;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                // Best effort: the window may be closing.
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .register_asynchronous_uri_scheme_protocol(covers::SCHEME, covers::serve)
        .on_window_event(uploads::on_window_event)
        .setup(|app| {
            let network = Arc::new(Network::new()?);
            let site: Site = Arc::new(Synthwaves::new(network, Arc::new(secrets::SystemSecrets::default())));
            app.manage(uploads::new(app.handle(), site.clone())?);
            app.manage(downloads::new(app.handle(), site.clone())?);
            app.manage(site);
            app.manage(covers::Shown::default());
            app.manage(updates::Updates::default());
            menu::install(app)?;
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
            updates::restart_to_update,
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
