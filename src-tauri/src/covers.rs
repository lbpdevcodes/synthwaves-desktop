//! Covers for the page, which need the session to fetch: `cover://localhost/3?of=<server>`.
//! The server is named for the web view, which keeps a cover by its address: two
//! servers count their covers alike.

use std::collections::VecDeque;
use std::sync::{Mutex, MutexGuard, PoisonError};

use synthwaves_core::{Home, Picture};
use tauri::http::{Request, Response, StatusCode};
use tauri::{AppHandle, Manager, UriSchemeContext, UriSchemeResponder, Wry};

use crate::Site;
use crate::downloads::Kept;

pub const SCHEME: &str = "cover";

/// Covers shown lately, so scrolling back does not fetch them again. In memory
/// only, and emptied on signing out.
#[derive(Default)]
pub struct Shown(Mutex<Recent>);

#[derive(Default)]
struct Recent {
    /// The oldest first.
    covers: VecDeque<(Home, i64, Picture)>,
    size: usize,
}

impl Shown {
    const MOST: usize = 96 * 1024 * 1024;

    pub fn clear(&self) {
        *self.recent() = Recent::default();
    }

    fn find(&self, home: &Home, id: i64) -> Option<Picture> {
        let recent = self.recent();
        recent
            .covers
            .iter()
            .find(|(of, shown, _)| of == home && *shown == id)
            .map(|(.., cover)| cover.clone())
    }

    fn keep(&self, home: &Home, id: i64, cover: Picture) {
        let mut recent = self.recent();
        let known = recent.covers.iter().any(|(of, shown, _)| of == home && *shown == id);
        if known || cover.bytes.len() > Self::MOST {
            return;
        }
        recent.size += cover.bytes.len();
        recent.covers.push_back((home.clone(), id, cover));
        while recent.size > Self::MOST {
            let Some((.., oldest)) = recent.covers.pop_front() else {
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
    let site = app.state::<Site>();
    let home = site.signed_in().ok()??;
    if let Some(cover) = shown.find(&home, id) {
        return Some(cover);
    }
    // One kept with a downloaded song needs no server.
    let cover = match app.state::<Kept>().cover(id) {
        Some(cover) => cover,
        None => site.cover(id).await.ok()?,
    };
    shown.keep(&home, id, cover.clone());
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

    fn home(address: &str) -> Home {
        address.parse().unwrap()
    }

    fn cover(size: usize) -> Picture {
        Picture {
            content_type: "image/png".into(),
            bytes: vec![0; size],
        }
    }

    #[test]
    fn the_oldest_covers_make_room_for_new_ones() {
        let shown = Shown::default();
        let home = home("music.example.com");
        for id in 1..=3 {
            shown.keep(&home, id, cover(Shown::MOST / 2));
        }
        assert!(shown.find(&home, 1).is_none());
        assert!(shown.find(&home, 2).is_some() && shown.find(&home, 3).is_some());

        shown.clear();
        assert!(shown.find(&home, 3).is_none());
    }

    #[test]
    fn a_cover_of_one_server_is_never_shown_for_another() {
        let shown = Shown::default();
        let (one, other) = (home("one.example.com"), home("other.example.com"));
        shown.keep(&one, 3, cover(1));
        assert!(shown.find(&other, 3).is_none());

        shown.keep(&other, 3, cover(2));
        assert_eq!(shown.find(&one, 3), Some(cover(1)));
        assert_eq!(shown.find(&other, 3), Some(cover(2)));
    }
}
