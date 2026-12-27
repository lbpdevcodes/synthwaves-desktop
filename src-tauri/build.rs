/// Every command, named here so a window can call only what its capability
/// allows. Left out, Tauri lets every window call every command.
const COMMANDS: &[&str] = &[
    "change",
    "read",
    "restart_to_update",
    "set_cover",
    "sign_in",
    "sign_out",
    "signed_in",
    "stream",
    "subtitles",
    "update",
    "choose_uploads",
    "download",
    "download_again",
    "downloaded",
    "downloads",
    "remove_downloads",
    "revise_downloads",
    "stop_downloads",
    "clear_uploads",
    "stop_uploads",
    "upload_again",
    "uploads",
];

fn main() {
    let manifest = tauri_build::AppManifest::new().commands(COMMANDS);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest)).expect("tauri build");
}
