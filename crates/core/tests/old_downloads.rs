//! Downloads the Swift app left on the phone, taken over by this one.

mod support;

use std::path::{Path, PathBuf};
use std::sync::Arc;

use async_trait::async_trait;
use serde_json::{Value, json};
use support::{World, opened_with};
use synthwaves_core::storage::{Got, Source};
use synthwaves_core::{Downloads, Error, Keeping, OldDownloads};
use url::Url;

const MP3: &[u8] = include_bytes!("files/tagged.mp3");
const FLAC: &[u8] = include_bytes!("files/tagged.flac");

/// What was taken over needs no fetching.
struct Nothing;

#[async_trait]
impl Source for Nothing {
    async fn get(&self, from: Url, _: &Path, _: &(dyn Fn(u64, Option<u64>) + Send + Sync)) -> Result<Got, Error> {
        panic!("{from} was fetched");
    }
}

/// A phone the Swift app was on: its folder, and this app's beside it.
struct Phone(PathBuf);

impl Phone {
    fn new(name: &str) -> Self {
        let path = std::env::temp_dir().join(format!("synthwaves-old-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&path);
        std::fs::create_dir_all(path.join("old/art")).unwrap();
        std::fs::write(path.join("old/art/9-1700000000.jpg"), "a cover").unwrap();
        Self(path)
    }

    fn old(&self) -> PathBuf {
        self.0.join("old")
    }

    fn new_place(&self) -> PathBuf {
        self.0.join("new/https___synthwaves.test")
    }

    fn holds(&self, path: &str, bytes: &[u8]) {
        let place = self.old().join(path);
        std::fs::create_dir_all(place.parent().unwrap()).unwrap();
        std::fs::write(place, bytes).unwrap();
    }

    fn lists(&self, items: &[Value]) {
        std::fs::write(self.old().join("downloads.json"), json!(items).to_string()).unwrap();
    }

    fn opens(&self, old_server: &str) -> Opened {
        let world = opened_with(Some("42.sig"));
        let old = OldDownloads::new(self.old(), old_server.parse().unwrap());
        let downloads = Downloads::new(world.app.clone(), Arc::new(Nothing), self.0.join("new"), |_| {});
        Opened {
            world,
            downloads: downloads.taking_over(old),
        }
    }
}

impl Drop for Phone {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

struct Opened {
    world: World,
    downloads: Downloads,
}

impl Opened {
    fn now(&self) -> Vec<(i64, Keeping)> {
        let all = self.downloads.all().unwrap();
        all.into_iter().map(|one| (one.song.id, one.keeping)).collect()
    }

    fn song(&self) -> Value {
        serde_json::to_value(&self.downloads.all().unwrap()[0].song).unwrap()
    }
}

const HERE: &str = "https://synthwaves.test";

fn item(id: &str, path: &str) -> Value {
    json!({
        "id": id, "title": format!("Song {id}"), "artist": "Test Pilot", "albumTitle": "First Flight",
        "albumId": "9", "artistId": "4", "track": 1, "duration": 61, "localPath": path,
        "downloadedAt": "2026-11-20T10:00:00Z",
    })
}

fn kept(bytes: &[u8]) -> Keeping {
    Keeping::Kept {
        size: bytes.len() as u64,
    }
}

#[test]
fn a_song_is_moved_over_by_its_id_and_plays() {
    let phone = Phone::new("moved");
    phone.holds("Test Pilot/First Flight/01 Song 5.mp3", MP3);
    phone.lists(&[item("5", "Test Pilot/First Flight/01 Song 5.mp3")]);
    let opened = phone.opens(HERE);
    assert_eq!(opened.now(), [(5, kept(MP3))]);
    let sound = opened.downloads.sound(5).unwrap();
    assert_eq!((sound.content_type.as_str(), &*sound.bytes), ("audio/mpeg", MP3));
}

#[test]
fn it_is_a_song_as_the_page_knows_them() {
    let phone = Phone::new("shape");
    phone.holds("5.mp3", MP3);
    phone.lists(&[item("5", "5.mp3")]);
    let expected = json!({
        "id": 5, "title": "Song 5", "artist": "Test Pilot", "artist_id": 4, "album": "First Flight", "album_id": 9,
        "cover_id": null, "duration": 61.0, "gain_db": null, "has_audio": true,
    });
    assert_eq!(phone.opens(HERE).song(), expected);
}

#[test]
fn one_from_the_first_version_says_less_and_comes_too() {
    let phone = Phone::new("first");
    phone.holds("5.mp3", MP3);
    phone.lists(&[json!({
        "id": "5", "title": "Song 5", "artist": "Test Pilot", "localPath": "5.mp3", "downloadedAt": "2026-03-20T10:00:00Z",
    })]);
    let opened = phone.opens(HERE);
    assert_eq!(opened.now(), [(5, kept(MP3))]);
    assert_eq!(opened.song()["album"], "");
}

#[test]
fn its_type_is_what_the_file_holds_whatever_its_name_says() {
    let phone = Phone::new("type");
    phone.holds("5.mp3", FLAC);
    phone.lists(&[item("5", "5.mp3")]);
    assert_eq!(phone.opens(HERE).downloads.sound(5).unwrap().content_type, "audio/flac");
}

#[test]
fn a_refusal_the_old_app_kept_as_a_song_is_fetched_instead() {
    let phone = Phone::new("refusal");
    phone.holds("5.mp3", br#"{"subsonic-response":{"status":"failed"}}"#);
    phone.lists(&[item("5", "5.mp3")]);
    assert_eq!(phone.opens(HERE).now(), [(5, Keeping::Waiting)]);
}

#[test]
fn nothing_is_left_behind_once_all_have_moved() {
    let phone = Phone::new("tidy");
    phone.holds("Test Pilot/First Flight/01 Song 5.mp3", MP3);
    phone.lists(&[item("5", "Test Pilot/First Flight/01 Song 5.mp3")]);
    phone.opens(HERE).now();
    assert!(!phone.old().exists());
}

#[test]
fn a_file_the_old_app_never_listed_is_not_deleted() {
    let phone = Phone::new("stray");
    phone.holds("5.mp3", MP3);
    phone.holds("Somebody/Stray.mp3", MP3);
    phone.lists(&[item("5", "5.mp3")]);
    phone.opens(HERE).now();
    assert!(phone.old().join("Somebody/Stray.mp3").exists());
}

#[test]
fn they_are_still_here_at_the_next_launch() {
    let phone = Phone::new("next");
    phone.holds("5.mp3", MP3);
    phone.lists(&[item("5", "5.mp3")]);
    phone.opens(HERE).now();
    assert_eq!(phone.opens(HERE).now(), [(5, kept(MP3))]);
}

#[test]
fn another_servers_are_left_where_they_are() {
    let phone = Phone::new("other");
    phone.holds("5.mp3", MP3);
    phone.lists(&[item("5", "5.mp3")]);
    assert_eq!(phone.opens("https://other.test").now(), []);
    assert!(phone.old().join("5.mp3").exists() && phone.old().join("downloads.json").exists());
}

#[test]
fn a_move_that_was_cut_short_is_finished_at_the_next_launch() {
    let phone = Phone::new("short");
    let songs = [item("5", "5.mp3"), item("6", "6.mp3")];
    phone.holds("5.mp3", MP3);
    phone.holds("6.mp3", FLAC);
    phone.lists(&songs);
    phone.opens(HERE).now();
    // As if the app had ended with both listed, and only the first moved.
    std::fs::rename(phone.new_place().join("6"), phone.0.join("6")).unwrap();
    std::fs::create_dir_all(phone.old()).unwrap();
    std::fs::rename(phone.0.join("6"), phone.old().join("6.mp3")).unwrap();
    phone.lists(&songs);

    assert_eq!(phone.opens(HERE).now(), [(5, kept(MP3)), (6, kept(FLAC))]);
    assert!(!phone.old().exists());
}

#[test]
fn one_that_cannot_be_moved_stays_and_is_tried_again() {
    let phone = Phone::new("stuck");
    phone.holds("5.mp3", MP3);
    phone.lists(&[item("5", "5.mp3")]);
    // A folder where the song should go: nothing can be moved onto it.
    std::fs::create_dir_all(phone.new_place().join("5/in the way")).unwrap();
    assert_eq!(phone.opens(HERE).now(), [(5, Keeping::Waiting)]);
    assert!(phone.old().join("5.mp3").exists());

    std::fs::remove_dir_all(phone.new_place().join("5")).unwrap();
    assert_eq!(phone.opens(HERE).now(), [(5, kept(MP3))]);
}

#[test]
fn a_list_that_leads_out_of_the_folder_is_not_followed() {
    let phone = Phone::new("out");
    std::fs::write(phone.0.join("mine.mp3"), MP3).unwrap();
    phone.lists(&[item("5", "../mine.mp3")]);
    assert_eq!(phone.opens(HERE).now(), [(5, Keeping::Waiting)]);
    assert!(phone.0.join("mine.mp3").exists());
}

#[test]
fn a_list_that_cannot_be_read_is_left_alone() {
    let phone = Phone::new("unreadable");
    phone.holds("5.mp3", MP3);
    std::fs::write(phone.old().join("downloads.json"), "[{").unwrap();
    assert_eq!(phone.opens(HERE).now(), []);
    assert!(phone.old().join("5.mp3").exists() && phone.old().join("downloads.json").exists());
}

/// The album as the server has it now, renamed and with a cover.
fn album() -> String {
    json!({ "id": 9, "title": "Second Flight", "songs": [{
        "id": 5, "title": "Song 5, mended", "artist": "Test Pilot", "artist_id": 4, "album": "Second Flight",
        "album_id": 9, "cover_id": 3, "duration": 61.4, "gain_db": -3.5, "has_audio": true,
    }] })
    .to_string()
}

#[tokio::test]
async fn the_server_says_what_the_old_app_did_not_know() {
    let phone = Phone::new("told");
    phone.holds("5.mp3", MP3);
    phone.lists(&[item("5", "5.mp3")]);
    let opened = phone.opens(HERE);
    opened.now();
    opened.world.server.answers(200, &[], &album());
    opened
        .world
        .server
        .answers(200, &[("content-type", "image/png")], "png");
    opened.downloads.run().await;

    let song = opened.song();
    assert_eq!(
        (&song["title"], &song["gain_db"]),
        (&json!("Song 5, mended"), &json!(-3.5))
    );
    assert_eq!(opened.downloads.cover(3).unwrap().bytes, b"png");
    // Told once, it isn't asked again: this server would panic.
    phone.opens(HERE).downloads.run().await;
}

#[tokio::test]
async fn with_no_connection_the_server_is_asked_another_time() {
    let phone = Phone::new("later");
    phone.holds("5.mp3", MP3);
    phone.lists(&[item("5", "5.mp3")]);
    let opened = phone.opens(HERE);
    opened.now();
    opened.world.server.is_unreachable();
    opened.downloads.run().await;
    assert_eq!(opened.now(), [(5, kept(MP3))]);

    let later = phone.opens(HERE);
    later.now();
    later
        .world
        .server
        .answers(200, &[], &album().replace("\"cover_id\":3", "\"cover_id\":null"));
    later.downloads.run().await;
    assert_eq!(later.song()["title"], "Song 5, mended");
}

#[tokio::test]
async fn a_song_the_server_no_longer_has_is_kept_as_it_was() {
    let phone = Phone::new("no longer");
    phone.holds("5.mp3", MP3);
    phone.lists(&[item("5", "5.mp3")]);
    let opened = phone.opens(HERE);
    opened.now();
    opened.world.server.answers(404, &[], "");
    opened.downloads.run().await;
    assert_eq!(opened.now(), [(5, kept(MP3))]);
    assert_eq!(opened.song()["title"], "Song 5");
}

#[test]
fn a_song_listed_twice_is_not_lost_when_it_cannot_be_moved() {
    let phone = Phone::new("twice");
    phone.holds("5.mp3", MP3);
    phone.lists(&[item("5", "5.mp3"), item("5", "5.mp3")]);
    std::fs::create_dir_all(phone.new_place().join("5/in the way")).unwrap();
    phone.opens(HERE).now();
    assert!(phone.old().join("5.mp3").exists());
}
