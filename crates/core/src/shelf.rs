//! Where one server's downloads are on this computer: each song's file by its
//! id, the covers, and a list that says what they are.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::{Error, Home, Picture};

/// A song as the server lists it. Only what is needed here has a name, and the
/// rest goes back to the page as it came.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Song {
    pub id: i64,
    #[serde(default)]
    pub cover_id: Option<i64>,
    #[serde(flatten)]
    pub rest: Map<String, Value>,
}

impl Song {
    pub(crate) fn album(&self) -> Option<i64> {
        self.rest.get("album_id")?.as_i64()
    }
}

/// What a kept file holds.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct File {
    pub size: u64,
    pub content_type: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub(crate) struct Listed {
    pub song: Song,
    /// None for one that was asked for and hasn't come.
    pub file: Option<File>,
    /// Known only as another app wrote it down, until the server says the rest.
    #[serde(default)]
    pub sketched: bool,
}

/// A song from another app, and where its file is, if it has one.
pub(crate) struct Arrival {
    pub song: Song,
    pub file: Option<(PathBuf, File)>,
}

/// A song's sound, whole.
#[derive(Clone, Debug, PartialEq)]
pub struct Sound {
    pub content_type: String,
    pub bytes: Vec<u8>,
}

#[derive(Default, Serialize, Deserialize)]
struct Contents {
    songs: Vec<Listed>,
    /// The covers kept, and what type each is.
    #[serde(default)]
    covers: BTreeMap<i64, String>,
}

const LIST: &str = "downloads.json";

pub(crate) struct Shelf {
    folder: PathBuf,
    pub songs: Vec<Listed>,
    covers: BTreeMap<i64, String>,
}

impl Shelf {
    /// Finds what was kept from this server. A song whose file is gone is
    /// still wanted, and a file that never came whole is thrown away.
    pub fn open(root: &Path, home: &Home) -> Result<Self, Error> {
        let folder = root.join(name_of(home));
        std::fs::create_dir_all(&folder).map_err(|_| Error::NoRoom)?;
        let Contents { mut songs, covers } = read(&folder.join(LIST))?;
        for Listed { song, file, .. } in &mut songs {
            let size = std::fs::metadata(folder.join(song.id.to_string())).map(|file| file.len());
            if file.as_ref().map(|file| file.size) != size.ok() {
                *file = None;
            }
        }
        let mut shelf = Self { folder, songs, covers };
        shelf.sweep();
        Ok(shelf)
    }

    /// Where a song's file is, once it has come, and its type.
    pub fn sound(&self, id: i64) -> Result<(PathBuf, String), Error> {
        let file = self.songs.iter().find(|one| one.song.id == id);
        let file = file.and_then(|one| one.file.as_ref()).ok_or(Error::FileGone)?;
        Ok((self.place(id), file.content_type.clone()))
    }

    pub fn cover(&self, id: i64) -> Option<Picture> {
        let content_type = self.covers.get(&id)?.clone();
        let bytes = std::fs::read(self.cover_place(id)).ok()?;
        Some(Picture { content_type, bytes })
    }

    /// Covers of songs that are here, which aren't.
    pub fn missing_covers(&self) -> Vec<i64> {
        self.wanted_covers()
            .into_iter()
            .filter(|id| !self.covers.contains_key(id))
            .collect()
    }

    pub fn keep_cover(&mut self, id: i64, cover: &Picture) -> Result<(), Error> {
        std::fs::write(self.cover_place(id), &cover.bytes).map_err(|_| Error::NoRoom)?;
        self.covers.insert(id, cover.content_type.clone());
        self.save()
    }

    /// Where a song's file is while it comes.
    pub fn coming(&self, id: i64) -> PathBuf {
        self.folder.join(format!("{id}.part"))
    }

    /// Takes in the file that came for a song, if the song is still wanted.
    pub fn keep(&mut self, id: i64, file: File) -> Result<(), Error> {
        let coming = self.coming(id);
        let place = self.place(id);
        let Some(listed) = self.songs.iter_mut().find(|one| one.song.id == id) else {
            discard(&coming);
            return Ok(());
        };
        std::fs::rename(&coming, place).map_err(|_| Error::NoRoom)?;
        listed.file = Some(file);
        self.save()
    }

    /// Moves songs in. The list is written first, since a file it doesn't name is swept away at the
    /// next opening, and one it names that never came is only missed.
    pub fn take_in(&mut self, arrivals: Vec<Arrival>) -> Result<(), Error> {
        let before = self.songs.clone();
        let (mut moves, mut spare) = (Vec::new(), Vec::new());
        for Arrival { song, file } in arrivals {
            let id = song.id;
            let place = self.songs.iter().position(|one| one.song.id == id);
            let place = place.unwrap_or_else(|| {
                self.songs.push(Listed {
                    song,
                    file: None,
                    sketched: true,
                });
                self.songs.len() - 1
            });
            let listed = &mut self.songs[place];
            match file {
                // It is here already.
                Some((from, _)) if listed.file.is_some() => spare.push((id, from)),
                Some((from, file)) => {
                    listed.file = Some(file);
                    moves.push((id, from));
                }
                None => {}
            }
        }
        if let Err(error) = self.save() {
            self.songs = before;
            return Err(error);
        }
        moves.retain(|(id, from)| std::fs::rename(from, self.place(*id)).is_err());
        let is_stuck = |id: i64| moves.iter().any(|(stuck, _)| *stuck == id);
        for (_, from) in spare.iter().filter(|(id, _)| !is_stuck(*id)) {
            discard(from);
        }
        if moves.is_empty() {
            return Ok(());
        }
        for one in self.songs.iter_mut().filter(|one| is_stuck(one.song.id)) {
            one.file = None;
        }
        self.save()?;
        Err(Error::NoRoom)
    }

    /// Takes what the server says of an album's songs for those that were only sketched, and gives
    /// back which they are.
    pub fn fill_in(&mut self, album: i64, songs: Vec<Song>) -> Result<Vec<i64>, Error> {
        let mut ids = Vec::new();
        for one in &mut self.songs {
            if !one.sketched || one.song.album() != Some(album) {
                continue;
            }
            one.sketched = false;
            ids.push(one.song.id);
            if let Some(song) = songs.iter().find(|song| song.id == one.song.id) {
                one.song = song.clone();
            }
        }
        self.save()?;
        Ok(ids)
    }

    pub fn remove(&mut self, ids: &[i64]) -> Result<(), Error> {
        self.songs.retain(|one| !ids.contains(&one.song.id));
        for id in ids {
            discard(&self.place(*id));
        }
        let wanted = self.wanted_covers();
        for (id, _) in self.covers.extract_if(.., |id, _| !wanted.contains(id)) {
            discard(&self.folder.join(cover_name(id)));
        }
        self.save()
    }

    /// Written beside the old list and put in its place, so there is always a whole one.
    pub fn save(&self) -> Result<(), Error> {
        let contents = serde_json::json!({ "songs": self.songs, "covers": self.covers });
        let new = self.folder.join("downloads.new");
        std::fs::write(&new, contents.to_string())
            .and_then(|()| std::fs::rename(&new, self.folder.join(LIST)))
            .map_err(|_| Error::NoRoom)
    }

    /// Throws away every file nothing on the list has a use for, half a song
    /// too, so only before anything comes.
    fn sweep(&mut self) {
        let covers = self.wanted_covers();
        let folder = &self.folder;
        self.covers
            .retain(|id, _| covers.contains(id) && folder.join(cover_name(*id)).exists());
        let songs = self.songs.iter().filter(|one| one.file.is_some());
        let used: BTreeSet<_> = songs
            .map(|one| self.place(one.song.id))
            .chain(covers.into_iter().map(|id| self.cover_place(id)))
            .chain([self.folder.join(LIST), self.folder.join(SET_ASIDE)])
            .collect();
        for entry in std::fs::read_dir(&self.folder).into_iter().flatten().flatten() {
            if !used.contains(&entry.path()) {
                discard(&entry.path());
            }
        }
    }

    fn wanted_covers(&self) -> BTreeSet<i64> {
        let kept = self.songs.iter().filter(|one| one.file.is_some());
        kept.filter_map(|one| one.song.cover_id).collect()
    }

    fn place(&self, id: i64) -> PathBuf {
        self.folder.join(id.to_string())
    }

    fn cover_place(&self, id: i64) -> PathBuf {
        self.folder.join(cover_name(id))
    }
}

fn cover_name(id: i64) -> String {
    format!("cover-{id}")
}

const SET_ASIDE: &str = "downloads.unreadable";

/// A list this build can't read is set aside, not written over.
fn read(list: &Path) -> Result<Contents, Error> {
    let text = match std::fs::read(list) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Contents::default()),
        Err(_) => return Err(Error::FileLocked),
    };
    if let Ok(contents) = serde_json::from_slice(&text) {
        return Ok(contents);
    }
    std::fs::rename(list, list.with_file_name(SET_ASIDE)).map_err(|_| Error::FileLocked)?;
    Ok(Contents::default())
}

/// Best effort: a file left behind takes room, and harms nothing.
pub(crate) fn discard(file: &Path) {
    let _ = std::fs::remove_file(file);
}

/// Its address, with what a file system won't take left out.
fn name_of(home: &Home) -> String {
    home.to_string()
        .chars()
        .map(|one| match one {
            'a'..='z' | '0'..='9' | '.' | '-' => one,
            _ => '_',
        })
        .collect()
}
