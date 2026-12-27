//! Covers for the page, which need the session to fetch: `cover://localhost/3`.

use std::collections::VecDeque;
use std::sync::{Mutex, MutexGuard, PoisonError};

use synthwaves_core::{Picture, Synthwaves};
use tauri::http::{Request, Response, StatusCode};
use tauri::{AppHandle, Manager, UriSchemeContext, UriSchemeResponder, Wry};

pub const SCHEME: &str = "cover";

/// Covers shown lately, so scrolling back does not fetch them again. In memory
/// only, and emptied on signing out.
#[derive(Default)]
pub struct Shown(Mutex<Recent>);

#[derive(Default)]
struct Recent {
    /// The oldest first.
    covers: VecDeque<(i64, Picture)>,
    size: usize,
}

impl Shown {
    const MOST: usize = 96 * 1024 * 1024;

    pub fn clear(&self) {
        *self.recent() = Recent::default();
    }

    fn find(&self, id: i64) -> Option<Picture> {
        let recent = self.recent();
        recent
            .covers
            .iter()
            .find(|(shown, _)| *shown == id)
            .map(|(_, cover)| cover.clone())
    }

    fn keep(&self, id: i64, cover: Picture) {
        let mut recent = self.recent();
        if cover.bytes.len() > Self::MOST || recent.covers.iter().any(|(shown, _)| *shown == id) {
            return;
        }
        recent.size += cover.bytes.len();
        recent.covers.push_back((id, cover));
        while recent.size > Self::MOST {
            let Some((_, oldest)) = recent.covers.pop_front() else {
                break;
            };
            recent.size -= oldest.bytes.len();
        }
    }

    fn recent(&self) -> MutexGuard<'_, Recent> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

pub fn serve(context: UriSchemeContext<'_, Wry>, request: Request<Vec<u8>>, responder: UriSchemeResponder) {
    let app = context.app_handle().clone();
    let id = request.uri().path().trim_start_matches('/').parse().ok();
    tauri::async_runtime::spawn(async move {
        let cover = match id {
            Some(id) => find(&app, id).await,
            None => None,
        };
        responder.respond(respond(cover));
    });
}

async fn find(app: &AppHandle, id: i64) -> Option<Picture> {
    let shown = app.state::<Shown>();
    if let Some(cover) = shown.find(id) {
        return Some(cover);
    }
    let cover = app.state::<Synthwaves>().cover(id).await.ok()?;
    shown.keep(id, cover.clone());
    Some(cover)
}

fn respond(cover: Option<Picture>) -> Response<Vec<u8>> {
    let response = Response::builder().header("x-content-type-options", "nosniff");
    match cover {
        Some(cover) => response
            .header("content-type", cover.content_type)
            .header("cache-control", "private, max-age=86400")
            .body(cover.bytes),
        None => response.status(StatusCode::NOT_FOUND).body(vec![]),
    }
    .expect("fixed headers")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cover(size: usize) -> Picture {
        Picture {
            content_type: "image/png".into(),
            bytes: vec![0; size],
        }
    }

    #[test]
    fn the_oldest_covers_make_room_for_new_ones() {
        let shown = Shown::default();
        for id in 1..=3 {
            shown.keep(id, cover(Shown::MOST / 2));
        }
        assert!(shown.find(1).is_none());
        assert!(shown.find(2).is_some() && shown.find(3).is_some());

        shown.clear();
        assert!(shown.find(3).is_none());
    }
}
