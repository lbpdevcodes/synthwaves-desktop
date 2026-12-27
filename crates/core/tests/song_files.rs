//! What the app reads in a music file before it goes up.

use std::path::{Path, PathBuf};

use serde_json::json;
use synthwaves_core::{Error, SongFile, music_in};

fn file(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/files").join(name)
}

#[test]
fn the_tags_are_read_whatever_the_kind_of_file() {
    for (name, content_type) in [
        ("tagged.mp3", "audio/mpeg"),
        ("tagged.flac", "audio/flac"),
        ("tagged.m4a", "audio/mp4"),
        ("tagged.opus", "audio/opus"),
    ] {
        let song = SongFile::read(&file(name)).unwrap();
        assert_eq!((song.name.as_str(), song.content_type), (name, content_type));
        let told = |field: &str| song.details[field].clone();
        assert_eq!(told("title"), "Night Signal", "{name}");
        assert_eq!(told("artist"), "Test Pilot", "{name}");
        assert_eq!(told("album"), "Pretend Roads", "{name}");
        assert_eq!(told("genre"), "Synthwave", "{name}");
        assert_eq!(told("year"), 1986, "{name}");
        assert_eq!(
            (told("track_number"), told("disc_number")),
            (json!(3), json!(2)),
            "{name}"
        );
        let seconds = told("duration").as_f64().unwrap();
        assert!((0.9..1.1).contains(&seconds), "{name} lasts {seconds}");
        assert_eq!(told("file_format"), name.rsplit('.').next().unwrap());
    }
}

#[test]
fn a_flac_has_the_bitrate_the_server_gives_one() {
    let song = SongFile::read(&file("tagged.flac")).unwrap();
    assert_eq!(song.details["bitrate"], 705);
}

#[test]
fn the_cover_inside_goes_along() {
    let song = SongFile::read(&file("tagged.mp3")).unwrap();
    assert_eq!(song.details["cover_art_mime_type"], "image/png");
    // A PNG's first bytes, in base64.
    assert!(song.details["cover_art"].as_str().unwrap().starts_with("iVBORw0KGgo"));
}

#[test]
fn storage_is_told_the_size_and_the_md5() {
    let song = SongFile::read(&file("words.mp3"));
    assert_eq!(song.err(), Some(Error::NotMusic));
    let song = SongFile::read(&file("untagged.mp3")).unwrap();
    assert_eq!(song.size, std::fs::metadata(file("untagged.mp3")).unwrap().len());
    assert_eq!(song.checksum.len(), 24);
    assert!(song.checksum.ends_with("=="));
}

#[test]
fn what_a_file_does_not_say_is_left_out() {
    let song = SongFile::read(&file("untagged.mp3")).unwrap();
    for field in [
        "title",
        "artist",
        "album",
        "year",
        "genre",
        "track_number",
        "disc_number",
        "cover_art",
    ] {
        assert!(!song.details.contains_key(field), "{field}");
    }
}

#[test]
fn a_file_that_is_gone_says_so() {
    assert_eq!(SongFile::read(&file("nothing.mp3")).err(), Some(Error::FileGone));
}

#[test]
fn a_folder_gives_the_music_in_it_in_order() {
    let folder = std::env::temp_dir().join(format!("synthwaves-songs-{}", std::process::id()));
    let inner = folder.join("b side");
    std::fs::create_dir_all(&inner).unwrap();
    for name in [
        "2.MP3",
        "1.flac",
        "cover.jpg",
        "._1.flac",
        "notes.txt",
        "film.webm",
        "old.wma",
    ] {
        std::fs::write(folder.join(name), "").unwrap();
    }
    std::fs::write(inner.join("3.ogg"), "").unwrap();
    let found = music_in(vec![folder.clone(), folder.join("1.flac"), folder.join("cover.jpg")]);
    std::fs::remove_dir_all(&folder).unwrap();
    // The one named twice comes once.
    assert_eq!(
        found,
        [folder.join("1.flac"), folder.join("2.MP3"), inner.join("3.ogg")]
    );
}
