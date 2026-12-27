//! The menu bar. What the page does arrives there as a `menu` event with the
//! item's id, an action in `src/lib/shortcuts.ts`. The page hears the keys first, and
//! the menu only those it leaves. Space has no item of its own, because a menu would take it from
//! a text field.

use tauri::menu::{AboutMetadata, Menu, MenuItem, PredefinedMenuItem as System, Submenu, WINDOW_SUBMENU_ID};
use tauri::{App, Emitter};

pub fn install(app: &App) -> tauri::Result<()> {
    if cfg!(not(target_os = "macos")) {
        // Elsewhere a menu bar would sit inside the window, so the page listens for keys itself.
        return Ok(());
    }
    let item = |id, words, keys| MenuItem::with_id(app, id, words, true, keys);
    let line = || System::separator(app);
    let about = app.package_info();
    let ours = Submenu::with_items(
        app,
        &about.name,
        true,
        &[
            &System::about(
                app,
                None,
                Some(AboutMetadata {
                    name: Some(about.name.clone()),
                    version: Some(about.version.to_string()),
                    ..AboutMetadata::default()
                }),
            )?,
            &line()?,
            &item("sign_out", "Sign Out", None)?,
            &line()?,
            &System::hide(app, None)?,
            &System::hide_others(app, None)?,
            &line()?,
            &System::quit(app, None)?,
        ],
    )?;
    let file = Submenu::with_items(
        app,
        "File",
        true,
        &[
            &item("new_playlist", "New Playlist…", Some("Cmd+N"))?,
            &line()?,
            &item("upload", "Upload Music…", Some("Cmd+O"))?,
            &item("upload_folder", "Upload a Folder…", Some("Shift+Cmd+O"))?,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &System::undo(app, None)?,
            &System::redo(app, None)?,
            &line()?,
            &System::cut(app, None)?,
            &System::copy(app, None)?,
            &System::paste(app, None)?,
            &System::select_all(app, None)?,
        ],
    )?;
    let controls = Submenu::with_items(
        app,
        "Controls",
        true,
        &[
            &item("toggle", "Play or Pause", None)?,
            &item("next", "Next", Some("Cmd+Right"))?,
            &item("previous", "Previous", Some("Cmd+Left"))?,
            &line()?,
            &item("shuffle", "Shuffle", None)?,
            &item("repeat", "Repeat", None)?,
            &line()?,
            &item("louder", "Volume Up", Some("Cmd+Up"))?,
            &item("quieter", "Volume Down", Some("Cmd+Down"))?,
        ],
    )?;
    let go = Submenu::with_items(
        app,
        "Go",
        true,
        &[
            &item("back", "Back", Some("Cmd+["))?,
            &item("forward", "Forward", Some("Cmd+]"))?,
            &line()?,
            &item("home", "Home", Some("Cmd+1"))?,
            &item("playlists", "Playlists", Some("Cmd+2"))?,
            &item("artists", "Artists", Some("Cmd+3"))?,
            &item("albums", "Albums", Some("Cmd+4"))?,
            &item("videos", "Videos", Some("Cmd+5"))?,
            &item("downloads", "Downloads", Some("Cmd+6"))?,
            &line()?,
            &item("search", "Search", Some("Cmd+F"))?,
            &item("jump", "Go To…", Some("Cmd+K"))?,
            &item("now_playing", "Now Playing", Some("Cmd+0"))?,
            &item("queue", "Show or Hide Queue", Some("Cmd+U"))?,
        ],
    )?;
    let window = Submenu::with_id_and_items(
        app,
        WINDOW_SUBMENU_ID,
        "Window",
        true,
        &[
            &System::minimize(app, None)?,
            &System::fullscreen(app, None)?,
            &line()?,
            &System::close_window(app, None)?,
        ],
    )?;
    app.set_menu(Menu::with_items(app, &[&ours, &file, &edit, &go, &controls, &window])?)?;
    app.on_menu_event(|app, event| {
        // A window that is gone hears nothing.
        let _ = app.emit_to("main", "menu", event.id().as_ref());
    });
    Ok(())
}
