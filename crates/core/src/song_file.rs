use std::ffi::OsStr;
use std::fs::File;
use std::io::{ErrorKind, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use lofty::file::{AudioFile, FileType, TaggedFile, TaggedFileExt};
use lofty::picture::{Picture, PictureType};
use lofty::probe::Probe;
use lofty::tag::{Accessor, Tag};
use md5::{Digest, Md5};
use serde_json::{Map, Value};

use crate::Error;

/// The kinds whose tags can be read here. The server takes WMA and WebM too, but a file sent
/// without its tags would never get them.
const KINDS: [(&str, &str); 7] = [
    ("mp3", "audio/mpeg"),
    ("flac", "audio/flac"),
    ("ogg", "audio/ogg"),
    ("m4a", "audio/mp4"),
    ("aac", "audio/aac"),
    ("wav", "audio/wav"),
    ("opus", "audio/opus"),
];

/// A music file on this computer, and all the server wants to know of it.
#[derive(Clone, Debug)]
pub struct SongFile {
    pub path: PathBuf,
    pub name: String,
    pub content_type: &'static str,
    pub size: u64,
    /// The MD5, in base64, as storage checks it.
    pub checksum: String,
    /// What the tags say, by the import's own names. What they don't say is not here.
    pub details: Map<String, Value>,
}

impl SongFile {
    /// Reads the whole file, so not from an async task.
    pub fn read(path: &Path) -> Result<Self, Error> {
        let (format, content_type) = kind_of(path).ok_or(Error::NotMusic)?;
        let mut file = File::open(path).map_err(gone)?;
        let (size, checksum) = measured(&mut file).map_err(gone)?;
        file.rewind().map_err(gone)?;
        let mut details = details(file)?;
        details.insert("file_format".into(), format.into());
        Ok(Self {
            path: path.to_owned(),
            name: name_of(path),
            content_type,
            size,
            checksum,
            details,
        })
    }
}

pub(crate) fn name_of(path: &Path) -> String {
    path.file_name().unwrap_or_default().to_string_lossy().into_owned()
}

/// The music among these files and in these folders, however deep, each once.
pub fn music_in(places: Vec<PathBuf>) -> Vec<PathBuf> {
    let mut found = Vec::new();
    for place in places {
        gather(place, &mut found);
    }
    found
}

fn gather(place: PathBuf, found: &mut Vec<PathBuf>) {
    if place.is_dir() {
        let mut inside: Vec<_> = std::fs::read_dir(&place)
            .into_iter()
            .flatten()
            .flatten()
            // A link to a folder could lead back here.
            .filter(|entry| entry.file_type().is_ok_and(|kind| !kind.is_symlink()))
            .map(|entry| entry.path())
            .filter(|path| !is_hidden(path))
            .collect();
        inside.sort_by_key(|path| (path.is_dir(), path.clone()));
        for path in inside {
            gather(path, found);
        }
    } else if kind_of(&place).is_some() && !found.contains(&place) {
        found.push(place);
    }
}

/// The endings of the files `music_in` takes, for a file chooser.
pub fn music_endings() -> Vec<&'static str> {
    KINDS.map(|(ending, _)| ending).into()
}

fn is_hidden(path: &Path) -> bool {
    name_of(path).starts_with('.')
}

fn kind_of(path: &Path) -> Option<(&'static str, &'static str)> {
    let extension = path.extension().and_then(OsStr::to_str)?.to_lowercase();
    KINDS.into_iter().find(|(format, _)| *format == extension)
}

/// What a song's file holds, by its bytes first: a name can be wrong. None for
/// a server's answer in words, which an app that didn't look has kept as a song.
pub(crate) fn sound_type(path: &Path) -> Option<&'static str> {
    let mut first = [0];
    let mut file = File::open(path).ok()?;
    file.read_exact(&mut first).ok()?;
    if matches!(first, [b'{' | b'<']) {
        return None;
    }
    file.rewind().ok()?;
    let probe = Probe::new(std::io::BufReader::new(file)).guess_file_type().ok()?;
    Some(match probe.file_type() {
        Some(FileType::Mpeg) => "audio/mpeg",
        Some(FileType::Flac) => "audio/flac",
        Some(FileType::Mp4) => "audio/mp4",
        Some(FileType::Aac) => "audio/aac",
        Some(FileType::Wav) => "audio/wav",
        Some(FileType::Opus) => "audio/opus",
        Some(FileType::Vorbis) => "audio/ogg",
        _ => kind_of(path).map_or("audio/mpeg", |(_, content_type)| content_type),
    })
}

fn gone(error: std::io::Error) -> Error {
    match error.kind() {
        ErrorKind::PermissionDenied => Error::FileLocked,
        _ => Error::FileGone,
    }
}

/// The MD5 of a stretch of the file, in base64. Reads it all, so not from an async task.
pub(crate) fn checksum_of(path: &Path, from: u64, size: u64) -> Result<String, Error> {
    let mut file = File::open(path).map_err(gone)?;
    file.seek(SeekFrom::Start(from)).map_err(gone)?;
    let (read, checksum) = measured(&mut file.take(size)).map_err(gone)?;
    // A file that got shorter since is no longer the one chosen.
    if read == size {
        Ok(checksum)
    } else {
        Err(Error::FileGone)
    }
}

fn measured(file: &mut impl Read) -> std::io::Result<(u64, String)> {
    let (mut size, mut md5, mut some) = (0, Md5::new(), vec![0; 1 << 16]);
    loop {
        let read = file.read(&mut some)?;
        if read == 0 {
            return Ok((size, STANDARD.encode(md5.finalize())));
        }
        size += read as u64;
        md5.update(&some[..read]);
    }
}

fn details(file: File) -> Result<Map<String, Value>, Error> {
    let song = Probe::new(std::io::BufReader::new(file))
        .guess_file_type()
        .ok()
        .and_then(|probe| probe.read().ok())
        // The reader can take any bytes for an MP3, and finds nothing in them.
        .filter(|song| !song.properties().duration().is_zero())
        .ok_or(Error::NotMusic)?;
    let mut told = Map::new();
    let mut tell = |name: &str, value: Option<Value>| {
        if let Some(value) = value {
            told.insert(name.into(), value);
        }
    };
    tell("duration", Some(song.properties().duration().as_secs_f64().into()));
    tell("bitrate", bitrate(&song).map(Value::from));
    let Some(tag) = song.primary_tag().or_else(|| song.first_tag()) else {
        return Ok(told);
    };
    let words = |said: Option<std::borrow::Cow<'_, str>>| {
        said.filter(|words| !words.trim().is_empty())
            .map(|words| Value::from(words.into_owned()))
    };
    tell("title", words(tag.title()));
    tell("artist", words(tag.artist()));
    tell("album", words(tag.album()));
    tell("genre", words(tag.genre()));
    tell("year", tag.date().map(|date| date.year.into()));
    tell("track_number", tag.track().map(Value::from));
    tell("disc_number", tag.disk().map(Value::from));
    if let Some((picture, kind)) = cover(tag) {
        tell("cover_art", Some(STANDARD.encode(picture.data()).into()));
        tell("cover_art_mime_type", Some(kind.into()));
    }
    Ok(told)
}

/// Kilobits a second. The server has always known a FLAC by its samples' size,
/// one channel's worth, whatever the file takes.
fn bitrate(song: &TaggedFile) -> Option<u32> {
    let sound = song.properties();
    match (song.file_type(), sound.sample_rate(), sound.bit_depth()) {
        (FileType::Flac, Some(rate), Some(depth)) => Some(rate * u32::from(depth) / 1000),
        _ => sound.audio_bitrate(),
    }
}

fn cover(tag: &Tag) -> Option<(&Picture, &str)> {
    let pictures = tag.pictures();
    let picture = pictures
        .iter()
        .find(|picture| picture.pic_type() == PictureType::CoverFront)
        .or_else(|| pictures.first())?;
    Some((picture, picture.mime_type()?.as_str()))
}
