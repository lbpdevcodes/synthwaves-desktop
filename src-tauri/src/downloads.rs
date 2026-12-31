//! Songs kept on this computer: where, and what the page may ask of them. The
//! page never learns where a file is.

use std::sync::Arc;

use synthwaves_core::storage::Bucket;
use synthwaves_core::{Download, Downloads, Error, Song, Sound};
use tauri::async_runtime::{spawn, spawn_blocking};
use tauri::ipc::Response;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::Site;

pub type Kept = Arc<Downloads>;

/// In this computer's own data, which Windows doesn't carry to the person's others.
pub fn new(app: &AppHandle, site: Site) -> Result<Kept, Box<dyn std::error::Error>> {
    let folder = app.path().app_local_data_dir()?.join("downloads");
    let hearer = app.clone();
    let source = Arc::new(Bucket::new()?);
    let downloads = Downloads::new(site, source, folder, move |news| {
        // A window that is gone hears nothing.
        let _ = hearer.emit_to("main", "downloads", news);
    });
    #[cfg(target_os = "ios")]
    let downloads = match crate::swift_app::take_over(app) {
        Some(old) => downloads.taking_over(old),
        None => downloads,
    };
    Ok(Arc::new(downloads))
}

fn go(downloads: &Kept) {
    let downloads = downloads.clone();
    spawn(async move { downloads.run().await });
}

/// What is here and what is wanted. Those still wanted start to come.
#[tauri::command]
pub async fn downloads(kept: State<'_, Kept>) -> Result<Vec<Download>, Error> {
    let all = kept.all()?;
    go(&kept);
    Ok(all)
}

#[tauri::command]
pub async fn download(kept: State<'_, Kept>, songs: Vec<Song>) -> Result<(), Error> {
    kept.add(songs)?;
    go(&kept);
    Ok(())
}

#[tauri::command]
pub async fn download_again(kept: State<'_, Kept>) -> Result<(), Error> {
    kept.again()?;
    go(&kept);
    Ok(())
}

#[tauri::command]
pub async fn stop_downloads(kept: State<'_, Kept>) -> Result<(), Error> {
    kept.stop();
    Ok(())
}

#[tauri::command]
pub async fn remove_downloads(kept: State<'_, Kept>, ids: Vec<i64>) -> Result<(), Error> {
    kept.remove(&ids)
}

/// Edited songs can have new covers, which are fetched.
#[tauri::command]
pub async fn revise_downloads(kept: State<'_, Kept>, songs: Vec<Song>) -> Result<(), Error> {
    kept.revise(songs)?;
    go(&kept);
    Ok(())
}

/// A song's sound, for the page to play from memory: a web view plays no file
/// of ours alike on every system.
#[tauri::command]
pub async fn downloaded(kept: State<'_, Kept>, id: i64) -> Result<Response, Error> {
    let kept = kept.inner().clone();
    let sound = spawn_blocking(move || kept.sound(id))
        .await
        .map_err(|_| Error::FileGone)??;
    Ok(Response::new(parcel(sound)))
}

/// An answer in bytes has no room for a type, so it goes last: the sound, the
/// type, then the type's length in one byte.
fn parcel(sound: Sound) -> Vec<u8> {
    let Sound {
        content_type,
        mut bytes,
    } = sound;
    // No type is that long. One that was would go as none.
    let length = u8::try_from(content_type.len()).unwrap_or(0);
    bytes.extend(&content_type.as_bytes()[..usize::from(length)]);
    bytes.push(length);
    bytes
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_sound_goes_with_its_type_after_it() {
        let sound = Sound {
            content_type: "audio/mp4".into(),
            bytes: vec![1, 2],
        };
        assert_eq!(parcel(sound), b"\x01\x02audio/mp4\x09");
    }
}
