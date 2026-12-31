//! Everything the synthwaves.fm app does that is not a window: signing in, the
//! library and media links. Knows nothing about Tauri or a desktop.
#![forbid(unsafe_code)]
#![cfg_attr(not(test), warn(clippy::unwrap_used))]

mod client;
mod downloads;
mod error;
mod home;
pub mod http;
mod old_downloads;
mod session;
mod shelf;
mod song_file;
pub mod storage;
mod store;
mod token;
mod uploads;

pub use client::{Change, Media, Picture, Synthwaves};
pub use downloads::{Download, DownloadNews, Downloads, Keeping};
pub use error::Error;
pub use home::Home;
pub use old_downloads::OldDownloads;
pub use session::{Secrets, Session, SignIn};
pub use shelf::{Song, Sound};
pub use song_file::{SongFile, music_endings, music_in};
pub use token::Token;
pub use uploads::{Progress, Upload, Uploads};
