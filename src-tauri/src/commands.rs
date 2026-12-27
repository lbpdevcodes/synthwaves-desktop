//! What the page may ask for. Each is also named in `build.rs` and
//! `capabilities/main.json`.

use std::sync::Arc;

use serde::Deserialize;
use serde_json::Value;
use synthwaves_core::{Change, Error, Media, Uploads};
use tauri::State;
use tauri::ipc::{InvokeBody, Request};

use crate::Site;
use crate::covers::Shown;
use crate::downloads::Kept;

type App<'a> = State<'a, Site>;

#[derive(Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum Method {
    Put,
    Post,
    Delete,
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Song,
    Video,
}

/// The server the person is signed in to.
#[tauri::command]
pub async fn signed_in(app: App<'_>) -> Result<Option<String>, Error> {
    Ok(app.signed_in()?.map(|home| home.to_string()))
}

/// Gives back the server's address in full, however it was typed.
#[tauri::command]
pub async fn sign_in(
    app: App<'_>,
    uploads: State<'_, Arc<Uploads>>,
    downloads: State<'_, Kept>,
    server: String,
    email: String,
    password: String,
) -> Result<String, Error> {
    // The last sign-in can have ended by itself, with files still in line.
    uploads.forget();
    downloads.close();
    let home = app.sign_in(&server, &email, &password).await?;
    Ok(home.to_string())
}

/// What was downloaded stays on this computer.
#[tauri::command]
pub async fn sign_out(
    app: App<'_>,
    shown: State<'_, Shown>,
    uploads: State<'_, Arc<Uploads>>,
    downloads: State<'_, Kept>,
) -> Result<(), Error> {
    uploads.forget();
    downloads.close();
    shown.clear();
    app.sign_out().await
}

#[tauri::command]
pub async fn read(app: App<'_>, path: String) -> Result<Value, Error> {
    app.read(&path).await
}

#[tauri::command]
pub async fn change(app: App<'_>, method: Method, path: String, body: Option<Value>) -> Result<Value, Error> {
    let change = match method {
        Method::Put => Change::Put(body),
        Method::Post => Change::Post(body.unwrap_or_default()),
        Method::Delete => Change::Delete,
    };
    app.change(change, &path).await
}

/// The picture's bytes are the whole message, so the album is named beside them.
#[tauri::command]
pub async fn set_cover(app: App<'_>, request: Request<'_>) -> Result<Value, Error> {
    let album = request
        .headers()
        .get("album")
        .and_then(|id| id.to_str().ok()?.parse().ok());
    let (Some(album), Some(picture)) = (album, picture(request.body())) else {
        return Err(Error::Unreadable);
    };
    app.set_cover(album, picture).await
}

/// Where a web view blocks Tauri's own protocol, bytes come as a list of numbers.
fn picture(body: &InvokeBody) -> Option<Vec<u8>> {
    match body {
        InvokeBody::Raw(bytes) => Some(bytes.clone()),
        InvokeBody::Json(numbers) => Vec::deserialize(numbers).ok(),
    }
}

#[tauri::command]
pub async fn stream(app: App<'_>, kind: Kind, id: i64) -> Result<String, Error> {
    let media = match kind {
        Kind::Song => Media::Song(id),
        Kind::Video => Media::Video(id),
    };
    app.stream(media).await.map(String::from)
}

#[tauri::command]
pub async fn subtitles(app: App<'_>, video: i64, id: i64) -> Result<String, Error> {
    app.subtitles(video, id).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_picture_arrives_whole_whichever_way_the_window_sends_it() {
        assert_eq!(picture(&InvokeBody::Raw(vec![0, 255])), Some(vec![0, 255]));
        assert_eq!(
            picture(&InvokeBody::Json(serde_json::json!([0, 255]))),
            Some(vec![0, 255])
        );
        assert_eq!(picture(&InvokeBody::Json(serde_json::json!({"a": 1}))), None);
    }
}
