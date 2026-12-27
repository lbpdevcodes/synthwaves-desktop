//! synthwaves.fm for macOS, Windows and Linux: the window, the menu and the
//! password store around `synthwaves-core`.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#![forbid(unsafe_code)]
#![cfg_attr(not(test), warn(clippy::unwrap_used))]

mod commands;
mod covers;
mod menu;
mod secrets;
mod updates;

use std::sync::Arc;

use synthwaves_core::Synthwaves;
use synthwaves_core::http::Network;
use tauri::Manager;
use url::Url;

const HOME: &str = "https://synthwaves.fm";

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
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .register_asynchronous_uri_scheme_protocol(covers::SCHEME, covers::serve)
        .setup(|app| {
            let home = Url::parse(HOME)?;
            let network = Arc::new(Network::new()?);
            app.manage(Synthwaves::new(
                home,
                network,
                Arc::new(secrets::SystemSecrets::default()),
            ));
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
            updates::restart_to_update,
            updates::update,
        ])
        .run(tauri::generate_context!())
        .expect("the app starts");
}
