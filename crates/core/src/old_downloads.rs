//! What the Swift app kept on a phone, which this app replaces there: a folder
//! of songs named for people, and a list that says which is which.

use std::path::{Component, Path, PathBuf};

use serde::Deserialize;
use serde_json::{Value, json};

use crate::shelf::{Arrival, File, Shelf, Song, discard};
use crate::song_file::sound_type;
use crate::{Error, Home};

const LIST: &str = "downloads.json";
/// Its covers go by an album and a time, which no song here can name. The server has them.
const COVERS: &str = "art";

/// The Swift app's downloads, all from the one server it was signed in to.
pub struct OldDownloads {
    folder: PathBuf,
    home: Home,
}

/// A song as the Swift app listed it. Its first version didn't say everything.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Item {
    id: String,
    title: String,
    artist: String,
    album_title: Option<String>,
    album_id: Option<String>,
    artist_id: Option<String>,
    duration: Option<f64>,
    local_path: PathBuf,
}

impl OldDownloads {
    pub fn new(folder: PathBuf, home: Home) -> Self {
        Self { folder, home }
    }

    pub(crate) fn are_from(&self, home: &Home) -> bool {
        self.home == *home
    }

    /// Moves them to the shelf. The old list goes last, so a move that was cut
    /// short is finished the next time. A list that can't be read is left alone.
    pub(crate) fn move_to(&self, shelf: &mut Shelf) -> Result<(), Error> {
        let list = self.folder.join(LIST);
        let Ok(text) = std::fs::read(&list) else {
            return Ok(());
        };
        let items: Vec<Item> = serde_json::from_slice(&text).map_err(|_| Error::Unreadable)?;
        shelf.take_in(items.into_iter().filter_map(|item| self.arrival(item)).collect())?;
        discard(&list);
        // Best effort: what stays takes room, and harms nothing.
        let _ = std::fs::remove_dir_all(self.folder.join(COVERS));
        remove_empty(&self.folder);
        Ok(())
    }

    /// None for an id no server gave.
    fn arrival(&self, item: Item) -> Option<Arrival> {
        let file = self.file(&item.local_path);
        Some(Arrival {
            song: item.into_song()?,
            file,
        })
    }

    fn file(&self, path: &Path) -> Option<(PathBuf, File)> {
        let inside = path.components().all(|part| matches!(part, Component::Normal(_)));
        let place = inside.then(|| self.folder.join(path))?;
        let size = std::fs::metadata(&place).ok().filter(|file| file.is_file())?.len();
        let content_type = sound_type(&place)?.to_owned();
        Some((place, File { size, content_type }))
    }
}

impl Item {
    /// As the server lists one. What only the server knows is empty until it says.
    fn into_song(self) -> Option<Song> {
        let number = |id: Option<String>| id.and_then(|id| id.parse::<i64>().ok()).unwrap_or(0);
        let rest = json!({
            "title": self.title,
            "artist": self.artist,
            "artist_id": number(self.artist_id),
            "album": self.album_title.unwrap_or_default(),
            "album_id": number(self.album_id),
            "duration": self.duration,
            "gain_db": null,
            "has_audio": true,
        });
        Some(Song {
            id: self.id.parse().ok()?,
            cover_id: None,
            rest: rest.as_object().cloned()?,
        })
    }
}

/// An album's songs, in the server's answer.
pub(crate) fn songs_of(album: &Value) -> Vec<Song> {
    let songs = album["songs"].as_array().into_iter().flatten();
    songs
        .filter_map(|song| serde_json::from_value(song.clone()).ok())
        .collect()
}

/// Takes away the folders with nothing in them, this one last.
fn remove_empty(folder: &Path) {
    for entry in std::fs::read_dir(folder).into_iter().flatten().flatten() {
        if entry.file_type().is_ok_and(|kind| kind.is_dir()) {
            remove_empty(&entry.path());
        }
    }
    // The system refuses one that holds anything.
    let _ = std::fs::remove_dir(folder);
}
