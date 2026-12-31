//! Files on their way up, one after another.

mod support;

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use md5::{Digest, Md5};
use serde_json::Value;
use support::{Shelf, World, opened_with};
use synthwaves_core::http::Method;
use synthwaves_core::{Error, Progress, Upload, Uploads};

const LINK: &str = r#"{"signed_id":"signed-1","direct_upload":{"url":"https://bucket.91ca54d7850d252a697743ed85f8491b.r2.cloudflarestorage.com/key?sig=1","headers":{"Content-Type":"audio/mpeg","Content-MD5":"abc=="}}}"#;
const FILED: &str = r#"{"id":5,"title":"Night Signal","artist":"Test Pilot","album":"Pretend Roads","created":true}"#;

struct Going {
    world: World,
    shelf: Arc<Shelf>,
    uploads: Arc<Uploads>,
    heard: Arc<Mutex<Vec<Upload>>>,
    /// Whether files are on their way, as last heard.
    going: Arc<Mutex<bool>>,
}

fn file(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/files").join(name)
}

fn going() -> Going {
    going_with(u64::MAX)
}

/// Files larger than this go in parts.
fn going_with(at_once: u64) -> Going {
    going_as(|uploads| uploads.at_once_up_to(at_once))
}

/// The files are copies made for the app.
fn going_with_copies() -> Going {
    going_as(Uploads::of_copies)
}

fn going_as(set_up: impl FnOnce(Uploads) -> Uploads) -> Going {
    let world = opened_with(Some("42.sig"));
    let shelf = Arc::new(Shelf::default());
    let heard = Arc::new(Mutex::new(Vec::new()));
    let hears = heard.clone();
    let going = Arc::new(Mutex::new(true));
    let moving = going.clone();
    let uploads = Uploads::new(world.app.clone(), shelf.clone(), move |going, changed: &[Upload]| {
        *moving.lock().unwrap() = going;
        hears.lock().unwrap().extend_from_slice(changed);
    });
    let uploads = Arc::new(set_up(uploads));
    Going {
        world,
        shelf,
        uploads,
        heard,
        going,
    }
}

impl Going {
    fn mints(&self) {
        self.world
            .server
            .answers(200, &[], r#"{"email":"a@b.c","subsonic_password":"s3cret"}"#);
        self.world.server.answers(200, &[], r#"{"token":"t1"}"#);
    }
    fn links(&self) {
        self.world.server.answers(201, &[], LINK);
    }
    /// Starts an upload in parts of this size.
    fn starts(&self, part_size: u64) {
        let started = format!(r#"{{"signed_id":"signed-1","upload_id":"up/1","part_size":{part_size}}}"#);
        self.world.server.answers(201, &[], &started);
    }
    fn links_part(&self) {
        self.world.server.answers(
            201,
            &[],
            r#"{"url":"https://synthwaves.test/files/part","headers":{"Content-MD5":"abc=="}}"#,
        );
    }
    fn joins(&self) {
        self.world.server.answers(200, &[], r#"{"signed_id":"signed-1"}"#);
    }
    fn files(&self) {
        self.world.server.answers(201, &[], FILED);
    }
    fn now(&self) -> Vec<Progress> {
        self.uploads.all().into_iter().map(|one| one.progress).collect()
    }
}

#[tokio::test]
async fn a_song_goes_to_storage_and_is_filed_with_its_tags() {
    let going = going();
    going.mints();
    going.links();
    going.files();
    going.uploads.add(vec![file("tagged.mp3")]);
    going.uploads.run().await;

    assert_eq!(going.now(), [Progress::Done { already_there: false }]);
    let asked = going.world.server.asked();
    let sent: Vec<_> = asked[2..]
        .iter()
        .map(|one| (one.method, one.url.as_str(), one.pass.as_str()))
        .collect();
    assert_eq!(
        sent,
        [
            (
                Method::Post,
                "https://synthwaves.test/api/import/direct_uploads",
                "token t1"
            ),
            (Method::Post, "https://synthwaves.test/api/import/tracks", "token t1"),
        ]
    );
    let link: Value = serde_json::from_str(&asked[2].body).unwrap();
    assert_eq!(
        (&link["filename"], &link["content_type"]),
        (&"tagged.mp3".into(), &"audio/mpeg".into())
    );
    assert_eq!(link["byte_size"], std::fs::metadata(file("tagged.mp3")).unwrap().len());
    let filed: Value = serde_json::from_str(&asked[3].body).unwrap();
    assert_eq!(
        (&filed["signed_blob_id"], &filed["artist"]),
        (&"signed-1".into(), &"Test Pilot".into())
    );

    let put = &going.shelf.puts()[0];
    assert!(put.url.as_str().ends_with("/key?sig=1"));
    assert_eq!(
        put.headers,
        [
            ("Content-MD5".to_owned(), "abc==".to_owned()),
            ("Content-Type".to_owned(), "audio/mpeg".to_owned())
        ]
    );
    assert_eq!(put.path, file("tagged.mp3"));
}

#[tokio::test]
async fn each_step_is_told_as_it_comes() {
    let going = going();
    going.mints();
    going.links();
    going.files();
    going.uploads.add(vec![file("tagged.mp3")]);
    going.uploads.run().await;
    let told: Vec<_> = going
        .heard
        .lock()
        .unwrap()
        .iter()
        .map(|one| one.progress.clone())
        .collect();
    assert_eq!(
        told,
        [
            Progress::Waiting,
            Progress::Sending { percent: 0 },
            Progress::Sending { percent: 50 },
            Progress::Sending { percent: 100 },
            Progress::Done { already_there: false },
        ]
    );
}

#[tokio::test]
async fn a_song_the_library_has_is_no_failure() {
    let going = going();
    going.mints();
    going.links();
    going.world.server.answers(200, &[], r#"{"id":5,"created":false}"#);
    going.uploads.add(vec![file("tagged.mp3")]);
    going.uploads.run().await;
    assert_eq!(going.now(), [Progress::Done { already_there: true }]);
}

#[tokio::test]
async fn one_that_fails_does_not_stop_the_next() {
    let going = going();
    going.mints();
    going.links();
    going.files();
    going.uploads.add(vec![file("words.mp3"), file("tagged.mp3")]);
    going.uploads.run().await;
    assert_eq!(
        going.now(),
        [
            Progress::Failed { error: Error::NotMusic },
            Progress::Done { already_there: false }
        ]
    );
}

#[tokio::test]
async fn trying_again_does_not_send_a_file_that_arrived() {
    let going = going();
    going.mints();
    going.links();
    going.world.server.is_unreachable();
    going.uploads.add(vec![file("tagged.mp3")]);
    going.uploads.run().await;
    assert_eq!(going.now(), [Progress::Failed { error: Error::Offline }]);

    going.files();
    going.uploads.retry();
    going.uploads.run().await;
    assert_eq!(going.now(), [Progress::Done { already_there: false }]);
    assert_eq!(going.shelf.puts().len(), 1);
}

#[tokio::test]
async fn one_the_server_refused_is_sent_afresh() {
    let going = going();
    going.mints();
    going.links();
    going.world.server.answers(500, &[], "");
    going.uploads.add(vec![file("tagged.mp3")]);
    going.uploads.run().await;
    going.links();
    going.files();
    going.uploads.retry();
    going.uploads.run().await;
    assert_eq!(going.now(), [Progress::Done { already_there: false }]);
    assert_eq!(going.shelf.puts().len(), 2);
}

#[tokio::test]
async fn stopping_puts_the_one_on_its_way_back_to_waiting() {
    let going = going();
    going.mints();
    going.links();
    going.shelf.never_answers();
    going.uploads.add(vec![file("tagged.mp3"), file("tagged.flac")]);
    let running = tokio::spawn({
        let uploads = going.uploads.clone();
        async move { uploads.run().await }
    });
    going.shelf.reached().await;
    going.uploads.stop();
    running.await.unwrap();
    assert_eq!(going.now(), [Progress::Waiting, Progress::Waiting]);
    assert!(!*going.going.lock().unwrap());
    assert_eq!(going.shelf.puts().len(), 1);
}

#[tokio::test]
async fn a_lost_sign_in_stops_them_all() {
    let going = going();
    going.world.server.answers(302, &[("location", "/session/new")], "");
    going.uploads.add(vec![file("tagged.mp3"), file("tagged.flac")]);
    going.uploads.run().await;
    assert_eq!(
        going.now(),
        [
            Progress::Failed {
                error: Error::SignedOut
            },
            Progress::Waiting
        ]
    );
}

#[tokio::test]
async fn a_second_run_leaves_the_first_to_it() {
    let going = going();
    going.mints();
    going.links();
    going.files();
    going.links();
    going.files();
    going.uploads.add(vec![file("tagged.mp3")]);
    let more = async {
        going.uploads.add(vec![file("tagged.flac")]);
        going.uploads.run().await;
    };
    tokio::join!(going.uploads.run(), more);
    assert_eq!(going.now(), vec![Progress::Done { already_there: false }; 2]);
    assert_eq!(going.shelf.puts().len(), 2);
}

#[tokio::test]
async fn forgetting_them_stops_the_one_on_its_way() {
    let going = going();
    going.mints();
    going.links();
    going.shelf.never_answers();
    going.uploads.add(vec![file("tagged.mp3"), file("tagged.flac")]);
    let running = tokio::spawn({
        let uploads = going.uploads.clone();
        async move { uploads.run().await }
    });
    going.shelf.reached().await;
    going.uploads.forget();
    running.await.unwrap();
    assert!(going.now().is_empty());
    assert_eq!(going.shelf.puts().len(), 1);
}

#[tokio::test]
async fn a_file_goes_nowhere_but_our_own_storage() {
    let going = going();
    going.mints();
    going.world.server.answers(
        201,
        &[],
        r#"{"signed_id":"s","direct_upload":{"url":"https://elsewhere.test/key","headers":{}}}"#,
    );
    going.uploads.add(vec![file("tagged.mp3")]);
    going.uploads.run().await;
    assert_eq!(
        going.now(),
        [Progress::Failed {
            error: Error::Unreadable
        }]
    );
    assert!(going.shelf.puts().is_empty());
}

#[tokio::test]
async fn a_song_goes_to_the_server_itself_when_that_is_where_it_keeps_files() {
    let going = going();
    going.mints();
    going.world.server.answers(
        201,
        &[],
        r#"{"signed_id":"signed-1","direct_upload":{"url":"https://synthwaves.test/files/signed-link","headers":{"Content-Type":"audio/mpeg"}}}"#,
    );
    going.files();
    going.uploads.add(vec![file("tagged.mp3")]);
    going.uploads.run().await;

    assert_eq!(going.now(), [Progress::Done { already_there: false }]);
    assert_eq!(
        going.shelf.puts()[0].url.as_str(),
        "https://synthwaves.test/files/signed-link"
    );
}

fn size_of(name: &str) -> u64 {
    std::fs::metadata(file(name)).unwrap().len()
}

/// Room for a file in two parts, the second a byte long.
fn all_but_one(name: &str) -> u64 {
    size_of(name) - 1
}

#[tokio::test]
async fn a_large_file_goes_in_parts_that_are_joined_before_it_is_filed() {
    let first = all_but_one("tagged.mp3");
    let going = going_with(first);
    going.mints();
    going.starts(first);
    going.links_part();
    going.links_part();
    going.joins();
    going.files();
    going.uploads.add(vec![file("tagged.mp3")]);
    going.uploads.run().await;

    assert_eq!(going.now(), [Progress::Done { already_there: false }]);
    let puts: Vec<_> = going.shelf.puts().iter().map(|put| (put.from, put.size)).collect();
    assert_eq!(puts, [(0, first), (first, 1)]);
    let asked = going.world.server.asked();
    let paths: Vec<_> = asked[2..]
        .iter()
        .map(|one| one.url.trim_start_matches("https://synthwaves.test/api/import/"))
        .collect();
    assert_eq!(
        paths,
        [
            "multipart_upload",
            "multipart_upload/parts",
            "multipart_upload/parts",
            "multipart_upload/completion",
            "tracks"
        ]
    );
    let last: Value = serde_json::from_str(&asked[4].body).unwrap();
    let bytes = std::fs::read(file("tagged.mp3")).unwrap();
    assert_eq!(
        last,
        serde_json::json!({
            "signed_id": "signed-1", "upload_id": "up/1", "part_number": 2, "byte_size": 1,
            "checksum": STANDARD.encode(Md5::digest(&bytes[bytes.len() - 1..])),
        })
    );
    let joined: Value = serde_json::from_str(&asked[5].body).unwrap();
    assert_eq!(
        joined["parts"],
        serde_json::json!([
            {"part_number": 1, "etag": "\"tag-0\""},
            {"part_number": 2, "etag": format!("\"tag-{first}\"")},
        ])
    );
}

#[tokio::test]
async fn a_large_file_has_one_percentage() {
    let half = size_of("tagged.mp3").div_ceil(2);
    let going = going_with(half);
    going.mints();
    going.starts(half);
    going.links_part();
    going.links_part();
    going.joins();
    going.files();
    going.uploads.add(vec![file("tagged.mp3")]);
    going.uploads.run().await;
    let told: Vec<_> = going
        .heard
        .lock()
        .unwrap()
        .iter()
        .filter_map(|one| match one.progress {
            Progress::Sending { percent } => Some(percent),
            _ => None,
        })
        .collect();
    assert!(told.is_sorted() && told.len() == 5, "{told:?}");
    assert_eq!(told.last(), Some(&100));
}

#[tokio::test(start_paused = true)]
async fn a_dropped_part_goes_again_and_the_others_do_not() {
    let first = all_but_one("tagged.mp3");
    let going = going_with(first);
    going.mints();
    going.starts(first);
    going.shelf.drops(2);
    for _ in 0..4 {
        going.links_part();
    }
    going.joins();
    going.files();
    going.uploads.add(vec![file("tagged.mp3")]);
    going.uploads.run().await;
    assert_eq!(going.now(), [Progress::Done { already_there: false }]);
    let from: Vec<_> = going.shelf.puts().iter().map(|put| put.from).collect();
    assert_eq!(from, [0, 0, 0, first]);
}

#[tokio::test(start_paused = true)]
async fn a_part_that_never_arrives_throws_the_upload_away() {
    let first = all_but_one("tagged.mp3");
    let going = going_with(first);
    going.mints();
    going.starts(first);
    going.shelf.drops(3);
    for _ in 0..3 {
        going.links_part();
    }
    going.world.server.answers(204, &[], "");
    going.uploads.add(vec![file("tagged.mp3")]);
    going.uploads.run().await;
    assert_eq!(going.now(), [Progress::Failed { error: Error::Offline }]);
    let last = going.world.server.asked().pop().unwrap();
    assert_eq!(
        (last.method, last.url.as_str()),
        (
            Method::Delete,
            "https://synthwaves.test/api/import/multipart_upload?signed_id=signed-1&upload_id=up%2F1"
        )
    );
}

#[tokio::test]
async fn a_part_goes_nowhere_but_our_own_storage() {
    let first = all_but_one("tagged.mp3");
    let going = going_with(first);
    going.mints();
    going.starts(first);
    going
        .world
        .server
        .answers(201, &[], r#"{"url":"https://elsewhere.test/part","headers":{}}"#);
    going.world.server.answers(204, &[], "");
    going.uploads.add(vec![file("tagged.mp3")]);
    going.uploads.run().await;
    assert_eq!(
        going.now(),
        [Progress::Failed {
            error: Error::Unreadable
        }]
    );
    assert!(going.shelf.puts().is_empty());
}

#[tokio::test]
async fn a_file_a_dropped_line_ended_goes_on_once_the_app_is_back() {
    let going = going();
    going.mints();
    going.links();
    going.shelf.drops(1);
    going.uploads.add(vec![file("tagged.mp3")]);
    going.uploads.run().await;
    assert_eq!(going.now(), [Progress::Failed { error: Error::Offline }]);

    going.uploads.woke();
    going.links();
    going.files();
    going.uploads.run().await;
    assert_eq!(going.now(), [Progress::Done { already_there: false }]);
}

#[tokio::test]
async fn a_file_cut_off_while_the_app_was_away_starts_over_by_itself() {
    let going = going();
    going.mints();
    going.links();
    going.shelf.holds();
    going.shelf.drops(1);
    going.uploads.add(vec![file("tagged.mp3")]);
    let run = tokio::spawn({
        let uploads = going.uploads.clone();
        async move { uploads.run().await }
    });
    going.shelf.reached().await;

    // The app is back before the dead line is noticed.
    going.uploads.woke();
    going.links();
    going.files();
    going.shelf.lets_go();
    run.await.unwrap();
    assert_eq!(going.now(), [Progress::Done { already_there: false }]);
}

#[tokio::test]
async fn uploads_somebody_stopped_stay_stopped_when_the_app_is_back() {
    let going = going();
    going.uploads.add(vec![file("tagged.mp3")]);
    going.uploads.stop();
    going.uploads.woke();
    going.uploads.run().await;
    assert_eq!(going.now(), [Progress::Waiting]);
}

/// A copy of a song, as iOS makes one for the app.
fn copy_of(name: &str, to: &str) -> PathBuf {
    let copy = std::env::temp_dir().join(format!("synthwaves-{}-{to}.mp3", std::process::id()));
    std::fs::copy(file(name), &copy).unwrap();
    copy
}

#[tokio::test]
async fn a_copy_made_for_the_app_goes_once_it_is_filed() {
    let going = going_with_copies();
    let copy = copy_of("tagged.mp3", "filed");
    going.mints();
    going.links();
    going.files();
    going.uploads.add(vec![copy.clone()]);
    going.uploads.run().await;
    assert_eq!(going.now(), [Progress::Done { already_there: false }]);
    assert!(!copy.exists());
}

#[tokio::test]
async fn a_copy_stays_while_it_can_be_tried_again_and_goes_when_given_up() {
    let going = going_with_copies();
    let copy = copy_of("tagged.mp3", "given-up");
    going.mints();
    going.links();
    going.shelf.drops(1);
    going.uploads.add(vec![copy.clone()]);
    going.uploads.run().await;
    assert!(copy.exists());

    going.uploads.forget();
    assert!(!copy.exists());
}

#[tokio::test]
async fn a_file_of_the_persons_own_is_never_deleted() {
    let going = going();
    let own = copy_of("tagged.mp3", "own");
    going.mints();
    going.links();
    going.files();
    going.uploads.add(vec![own.clone()]);
    going.uploads.run().await;
    going.uploads.forget();
    assert!(own.exists());
    std::fs::remove_file(own).unwrap();
}
