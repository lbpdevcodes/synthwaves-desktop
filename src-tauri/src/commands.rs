//! What the page may ask for. Each is also named in `build.rs` and
//! `capabilities/main.json`.

use serde::Deserialize;
use serde_json::Value;
use synthwaves_core::{Change, Error, Media, Synthwaves};
use tauri::State;

use crate::covers::Shown;

type App<'a> = State<'a, Synthwaves>;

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

#[tauri::command]
pub async fn signed_in(app: App<'_>) -> Result<bool, Error> {
    app.signed_in()
}

#[tauri::command]
pub async fn sign_in(app: App<'_>, email: String, password: String) -> Result<(), Error> {
    app.sign_in(&email, &password).await
}

#[tauri::command]
pub async fn sign_out(app: App<'_>, shown: State<'_, Shown>) -> Result<(), Error> {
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
