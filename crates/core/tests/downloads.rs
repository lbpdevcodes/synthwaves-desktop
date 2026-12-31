//! Songs kept on this computer.

mod support;

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use serde_json::{Value, json};
use support::{World, opened_with};
use synthwaves_core::storage::{Got, Source};
use synthwaves_core::{DownloadNews, Downloads, Error, Keeping, Song};
use tokio::sync::Notify;
use url::Url;

/// A folder of its own for each test, gone afterwards.
struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Self {
        let path = std::env::temp_dir().join(format!("synthwaves-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&path);
        Self(path)
    }
    /// Every file in it, by its path from here.
    fn files(&self) -> Vec<String> {
        fn look(at: &Path, found: &mut Vec<PathBuf>) {
            for entry in std::fs::read_dir(at).into_iter().flatten().flatten() {
                if entry.path().is_dir() {
                    look(&entry.path(), found);
                } else {
                    found.push(entry.path());
                }
            }
        }
        let mut found = Vec::new();
        look(&self.0, &mut found);
        let mut names: Vec<_> = found
            .iter()
            .map(|path| path.file_name().unwrap().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// Pretend storage, which sends every file as "sound of <address>".
#[derive(Default)]
struct Tap {
    asked: Mutex<Vec<String>>,
    failure: Mutex<Option<Error>>,
    silent: Mutex<bool>,
    /// Holds the rest of a file back until it is told to go on.
    held: Mutex<bool>,
    reached: Notify,
    go_on: Notify,
}

#[async_trait]
impl Source for Tap {
    async fn get(&self, from: Url, to: &Path, came: &(dyn Fn(u64, Option<u64>) + Send + Sync)) -> Result<Got, Error> {
        self.asked.lock().unwrap().push(from.to_string());
        let sound = format!("sound of {}", from.path());
        std::fs::write(to, &sound[..4]).unwrap();
        self.reached.notify_one();
        if *self.silent.lock().unwrap() {
            std::future::pending::<()>().await;
        }
        if *self.held.lock().unwrap() {
            self.go_on.notified().await;
        }
        if let Some(error) = self.failure.lock().unwrap().take() {
            return Err(error);
        }
        let size = sound.len() as u64;
        came(size / 2, Some(size));
        // An open file goes on being written after its name is gone.
        if to.exists() {
            std::fs::write(to, sound).unwrap();
        }
        came(size, Some(size));
        Ok(Got {
            size,
            content_type: Some("audio/flac".into()),
        })
    }
}

struct Keeps {
    world: World,
    tap: Arc<Tap>,
    downloads: Arc<Downloads>,
    heard: Arc<Mutex<Vec<DownloadNews>>>,
}

fn keeps(folder: &Folder) -> Keeps {
    let world = opened_with(Some("42.sig"));
    let tap = Arc::new(Tap::default());
    let heard = Arc::new(Mutex::new(Vec::new()));
    let hears = heard.clone();
    let downloads = Arc::new(Downloads::new(
        world.app.clone(),
        tap.clone(),
        folder.0.clone(),
        move |news| hears.lock().unwrap().push(news),
    ));
    Keeps {
        world,
        tap,
        downloads,
        heard,
    }
}

fn song(id: i64, cover: Option<i64>) -> Song {
    serde_json::from_value(json!({
        "id": id, "title": format!("Song {id}"), "artist": "Test Pilot", "cover_id": cover, "gain_db": -3.5, "has_audio": true,
    }))
    .unwrap()
}

impl Keeps {
    fn links(&self, id: i64) {
        let place = format!("https://synthwaves.test/files/{id}");
        self.world.server.answers(302, &[("location", &place)], "");
    }
    fn draws(&self) {
        self.world.server.answers(200, &[("content-type", "image/png")], "png");
    }
    fn now(&self) -> Vec<Keeping> {
        self.downloads
            .all()
            .unwrap()
            .into_iter()
            .map(|one| one.keeping)
            .collect()
    }
}

const KEPT: Keeping = Keeping::Kept { size: 17 };

#[tokio::test]
async fn a_song_is_kept_with_its_cover_and_can_be_heard_with_no_server() {
    let folder = Folder::new("kept");
    let keeps = keeps(&folder);
    keeps.links(5);
    keeps.draws();
    keeps.downloads.add(vec![song(5, Some(3))]).unwrap();
    keeps.downloads.run().await;

    assert_eq!(keeps.now(), [KEPT]);
    assert_eq!(*keeps.tap.asked.lock().unwrap(), ["https://synthwaves.test/files/5"]);
    let sound = keeps.downloads.sound(5).unwrap();
    assert_eq!(
        (sound.content_type.as_str(), sound.bytes.as_slice()),
        ("audio/flac", b"sound of /files/5".as_slice())
    );
    let cover = keeps.downloads.cover(3).unwrap();
    assert_eq!(
        (cover.content_type.as_str(), cover.bytes.as_slice()),
        ("image/png", b"png".as_slice())
    );
}

#[tokio::test]
async fn they_are_there_when_the_app_opens_again() {
    let folder = Folder::new("again");
    let before = keeps(&folder);
    before.links(5);
    before.downloads.add(vec![song(5, None)]).unwrap();
    before.downloads.run().await;

    let after = keeps(&folder);
    let all = after.downloads.all().unwrap();
    assert_eq!(all[0].keeping, KEPT);
    assert_eq!(
        serde_json::to_value(&all[0].song).unwrap(),
        serde_json::to_value(song(5, None)).unwrap()
    );
    assert!(after.downloads.sound(5).is_ok());
}

#[tokio::test]
async fn one_the_app_was_closed_on_still_waits_and_leaves_no_half_file() {
    let folder = Folder::new("closed");
    let before = keeps(&folder);
    *before.tap.silent.lock().unwrap() = true;
    before.links(5);
    before.downloads.add(vec![song(5, None), song(6, None)]).unwrap();
    let running = tokio::spawn({
        let downloads = before.downloads.clone();
        async move { downloads.run().await }
    });
    before.tap.reached.notified().await;
    running.abort();
    let _ = running.await;

    let after = keeps(&folder);
    assert_eq!(after.now(), [Keeping::Waiting, Keeping::Waiting]);
    assert_eq!(folder.files(), ["downloads.json"]);
}

#[tokio::test]
async fn a_song_whose_file_is_gone_is_fetched_again() {
    let folder = Folder::new("gone");
    let before = keeps(&folder);
    before.links(5);
    before.downloads.add(vec![song(5, None)]).unwrap();
    before.downloads.run().await;
    let file = std::fs::read_dir(folder.0.join("https___synthwaves.test")).unwrap();
    for entry in file.flatten().filter(|entry| entry.file_name() != "downloads.json") {
        std::fs::remove_file(entry.path()).unwrap();
    }
    assert!(before.downloads.sound(5).is_err());
    assert_eq!(keeps(&folder).now(), [Keeping::Waiting]);
}

#[tokio::test]
async fn how_far_it_is_is_told_in_steps_of_five() {
    let folder = Folder::new("told");
    let keeps = keeps(&folder);
    keeps.links(5);
    keeps.downloads.add(vec![song(5, None)]).unwrap();
    keeps.downloads.run().await;
    let heard = keeps.heard.lock().unwrap();
    let told: Vec<_> = heard
        .iter()
        .flat_map(|news| &news.downloads)
        .map(|one| one.keeping.clone())
        .collect();
    assert_eq!(
        told,
        [
            Keeping::Waiting,
            Keeping::Coming { percent: 0 },
            Keeping::Coming { percent: 45 },
            Keeping::Coming { percent: 100 },
            KEPT
        ]
    );
}

#[tokio::test]
async fn one_that_fails_says_why_and_the_next_goes_on() {
    let folder = Folder::new("fails");
    let keeps = keeps(&folder);
    keeps.world.server.answers(404, &[], "");
    keeps.links(6);
    keeps.downloads.add(vec![song(5, None), song(6, None)]).unwrap();
    keeps.downloads.run().await;
    assert_eq!(keeps.now(), [Keeping::Failed { error: Error::NotFound }, KEPT]);

    keeps.links(5);
    keeps.downloads.again().unwrap();
    keeps.downloads.run().await;
    assert_eq!(keeps.now(), [KEPT, KEPT]);
}

#[tokio::test]
async fn with_no_connection_the_rest_wait() {
    let folder = Folder::new("offline");
    let keeps = keeps(&folder);
    keeps.world.server.is_unreachable();
    keeps.downloads.add(vec![song(5, None), song(6, None)]).unwrap();
    keeps.downloads.run().await;
    assert_eq!(
        keeps.now(),
        [Keeping::Failed { error: Error::Offline }, Keeping::Waiting]
    );
}

#[tokio::test]
async fn a_file_that_breaks_off_is_not_kept() {
    let folder = Folder::new("breaks");
    let keeps = keeps(&folder);
    keeps.links(5);
    *keeps.tap.failure.lock().unwrap() = Some(Error::Refused { status: 403 });
    keeps.downloads.add(vec![song(5, None)]).unwrap();
    keeps.downloads.run().await;
    assert_eq!(
        keeps.now(),
        [Keeping::Failed {
            error: Error::Refused { status: 403 }
        }]
    );
    assert_eq!(folder.files(), ["downloads.json"]);
}

#[tokio::test]
async fn a_song_already_kept_is_not_fetched_twice() {
    let folder = Folder::new("twice");
    let keeps = keeps(&folder);
    keeps.links(5);
    keeps.downloads.add(vec![song(5, None), song(5, None)]).unwrap();
    keeps.downloads.run().await;
    keeps.downloads.add(vec![song(5, None)]).unwrap();
    keeps.downloads.run().await;
    assert_eq!(keeps.now(), [KEPT]);
    assert_eq!(keeps.tap.asked.lock().unwrap().len(), 1);
}

#[tokio::test]
async fn removing_a_song_takes_its_file_and_a_cover_no_other_song_has() {
    let folder = Folder::new("remove");
    let keeps = keeps(&folder);
    for id in [5, 6, 7] {
        keeps.links(id);
        if id != 6 {
            keeps.draws();
        }
    }
    keeps
        .downloads
        .add(vec![song(5, Some(3)), song(6, Some(3)), song(7, Some(4))])
        .unwrap();
    keeps.downloads.run().await;
    keeps.downloads.remove(&[5, 7]).unwrap();
    assert_eq!(keeps.now(), [KEPT]);
    assert_eq!(folder.files(), ["6", "cover-3", "downloads.json"]);
}

#[tokio::test]
async fn one_removed_on_its_way_is_not_kept() {
    let folder = Folder::new("on-its-way");
    let keeps = keeps(&folder);
    *keeps.tap.silent.lock().unwrap() = true;
    keeps.links(5);
    keeps.downloads.add(vec![song(5, None)]).unwrap();
    let running = tokio::spawn({
        let downloads = keeps.downloads.clone();
        async move { downloads.run().await }
    });
    keeps.tap.reached.notified().await;
    keeps.downloads.remove(&[5]).unwrap();
    running.await.unwrap();
    assert!(keeps.now().is_empty());
    assert_eq!(folder.files(), ["downloads.json"]);
}

#[tokio::test]
async fn an_edited_song_keeps_its_file_under_its_new_name() {
    let folder = Folder::new("edited");
    let keeps = keeps(&folder);
    keeps.links(5);
    keeps.downloads.add(vec![song(5, None)]).unwrap();
    keeps.downloads.run().await;
    let mut renamed = serde_json::to_value(song(5, Some(9))).unwrap();
    renamed["title"] = "Another name".into();
    keeps
        .downloads
        .revise(vec![serde_json::from_value(renamed.clone()).unwrap(), song(8, None)])
        .unwrap();
    // Its new cover is fetched the next time there is anything to do.
    keeps.draws();
    keeps.downloads.run().await;

    let after = self::keeps(&folder);
    let all = after.downloads.all().unwrap();
    assert_eq!(all.len(), 1);
    assert_eq!(serde_json::to_value(&all[0].song).unwrap(), renamed);
    assert!(after.downloads.sound(5).is_ok() && after.downloads.cover(9).is_some());
}

#[tokio::test]
async fn signing_out_keeps_them_for_that_server_alone() {
    let folder = Folder::new("servers");
    let keeps = keeps(&folder);
    keeps.links(5);
    keeps.downloads.add(vec![song(5, None)]).unwrap();
    keeps.downloads.run().await;

    keeps.downloads.close();
    keeps.world.server.answers(204, &[], "");
    keeps.world.app.sign_out().await.unwrap();
    assert_eq!(keeps.downloads.all().err(), Some(Error::SignedOut));

    for (server, count) in [("other.test", 0), ("synthwaves.test", 1)] {
        keeps.world.server.is_synthwaves();
        keeps
            .world
            .server
            .answers(302, &[("set-cookie", "session_id=43.sig")], "");
        keeps.world.app.sign_in(server, "a@b.c", "p").await.unwrap();
        assert_eq!(keeps.downloads.all().unwrap().len(), count, "{server}");
    }
}

#[tokio::test]
async fn a_list_that_cannot_be_read_is_set_aside_not_written_over() {
    let folder = Folder::new("unreadable");
    let place = folder.0.join("https___synthwaves.test");
    std::fs::create_dir_all(&place).unwrap();
    std::fs::write(place.join("downloads.json"), "{ not json").unwrap();
    let keeps = keeps(&folder);
    assert!(keeps.now().is_empty());
    assert!(folder.files().contains(&"downloads.unreadable".to_owned()));
}

#[test]
fn what_the_page_sends_has_to_be_a_song() {
    assert!(serde_json::from_value::<Song>(json!({"title": "No id"})).is_err());
    let whole: Value = serde_json::to_value(song(5, Some(3))).unwrap();
    assert_eq!(whole["gain_db"], -3.5);
}

#[tokio::test]
async fn removing_one_leaves_another_on_its_way() {
    let folder = Folder::new("another");
    let keeps = keeps(&folder);
    keeps.links(5);
    keeps.downloads.add(vec![song(5, None)]).unwrap();
    keeps.downloads.run().await;
    *keeps.tap.held.lock().unwrap() = true;
    keeps.links(6);
    keeps.downloads.add(vec![song(6, None)]).unwrap();
    let running = tokio::spawn({
        let downloads = keeps.downloads.clone();
        async move { downloads.run().await }
    });
    // Once for the first song, and once for this one.
    keeps.tap.reached.notified().await;
    while keeps.tap.asked.lock().unwrap().len() < 2 {
        tokio::task::yield_now().await;
    }
    keeps.downloads.remove(&[5]).unwrap();
    keeps.tap.go_on.notify_one();
    running.await.unwrap();
    assert_eq!(keeps.now(), [KEPT]);
}

#[tokio::test]
async fn a_cover_that_went_comes_back_with_its_song() {
    let folder = Folder::new("cover-back");
    let keeps = keeps(&folder);
    for _ in 0..2 {
        keeps.links(5);
        keeps.draws();
        keeps.downloads.add(vec![song(5, Some(3))]).unwrap();
        keeps.downloads.run().await;
        assert!(keeps.downloads.cover(3).is_some());
        keeps.downloads.remove(&[5]).unwrap();
        assert!(keeps.downloads.cover(3).is_none());
    }
}

#[tokio::test]
async fn a_cover_the_server_does_not_have_is_asked_for_once() {
    let folder = Folder::new("no-cover");
    let keeps = keeps(&folder);
    keeps.links(5);
    keeps.world.server.answers(404, &[], "");
    keeps.links(6);
    keeps.downloads.add(vec![song(5, Some(3)), song(6, Some(3))]).unwrap();
    keeps.downloads.run().await;
    assert_eq!(keeps.now(), [KEPT, KEPT]);
    assert_eq!(keeps.world.server.asked().len(), 3);
}

#[tokio::test]
async fn one_that_is_removed_is_told_as_gone() {
    let folder = Folder::new("told-gone");
    let keeps = keeps(&folder);
    keeps.downloads.add(vec![song(5, None), song(6, None)]).unwrap();
    keeps.downloads.remove(&[5]).unwrap();
    let heard = keeps.heard.lock().unwrap();
    let last = heard.last().unwrap();
    assert_eq!((last.downloads.len(), last.gone.as_slice()), (0, [5].as_slice()));
}

#[tokio::test]
async fn signing_out_ends_what_is_on_its_way() {
    let folder = Folder::new("ends");
    let keeps = keeps(&folder);
    *keeps.tap.silent.lock().unwrap() = true;
    keeps.links(5);
    keeps.links(6);
    keeps.downloads.add(vec![song(5, None), song(6, None)]).unwrap();
    let running = tokio::spawn({
        let downloads = keeps.downloads.clone();
        async move { downloads.run().await }
    });
    keeps.tap.reached.notified().await;
    keeps.downloads.close();
    // One that went on would wait here for ever.
    let ended = tokio::time::timeout(std::time::Duration::from_secs(1), running).await;
    assert!(ended.is_ok());
    assert_eq!(keeps.tap.asked.lock().unwrap().len(), 1);
    assert_eq!(folder.files(), ["downloads.json"]);
}

#[tokio::test]
async fn signing_in_again_fetches_though_the_last_run_has_not_ended() {
    let folder = Folder::new("overlap");
    let keeps = keeps(&folder);
    *keeps.tap.silent.lock().unwrap() = true;
    keeps.links(5);
    keeps.downloads.add(vec![song(5, None)]).unwrap();
    let running = tokio::spawn({
        let downloads = keeps.downloads.clone();
        async move { downloads.run().await }
    });
    keeps.tap.reached.notified().await;
    // The old run hasn't had its turn yet when the new one starts.
    keeps.downloads.close();
    *keeps.tap.silent.lock().unwrap() = false;
    keeps.links(5);
    assert_eq!(keeps.now(), [Keeping::Waiting]);
    keeps.downloads.run().await;
    let ended = tokio::time::timeout(std::time::Duration::from_secs(1), running).await;
    assert!(ended.is_ok());
    assert_eq!(keeps.now(), [KEPT]);
}

#[tokio::test]
async fn what_a_dropped_line_ended_goes_on_once_the_app_is_back() {
    let folder = Folder::new("back");
    let keeps = keeps(&folder);
    keeps.world.server.is_unreachable();
    keeps.downloads.add(vec![song(1, None), song(2, None)]).unwrap();
    keeps.downloads.run().await;
    assert_eq!(keeps.now()[0], Keeping::Failed { error: Error::Offline });

    keeps.downloads.woke().unwrap();
    keeps.links(1);
    keeps.links(2);
    keeps.downloads.run().await;
    assert!(keeps.now().iter().all(|one| matches!(one, Keeping::Kept { .. })));
}

#[tokio::test]
async fn one_cut_off_while_the_app_was_away_starts_over_by_itself() {
    let folder = Folder::new("cut-off");
    let keeps = keeps(&folder);
    *keeps.tap.held.lock().unwrap() = true;
    keeps.links(1);
    keeps.links(1);
    keeps.downloads.add(vec![song(1, None)]).unwrap();
    let run = tokio::spawn({
        let downloads = keeps.downloads.clone();
        async move { downloads.run().await }
    });
    keeps.tap.reached.notified().await;

    // The app is back before the dead line is noticed.
    keeps.downloads.woke().unwrap();
    *keeps.tap.failure.lock().unwrap() = Some(Error::Offline);
    *keeps.tap.held.lock().unwrap() = false;
    keeps.tap.go_on.notify_one();
    run.await.unwrap();
    assert!(matches!(keeps.now()[..], [Keeping::Kept { .. }]));
}

#[tokio::test]
async fn what_somebody_stopped_stays_stopped_when_the_app_is_back() {
    let folder = Folder::new("stays-stopped");
    let keeps = keeps(&folder);
    keeps.downloads.add(vec![song(1, None)]).unwrap();
    keeps.downloads.stop();
    keeps.downloads.woke().unwrap();
    keeps.downloads.run().await;
    assert_eq!(keeps.now(), [Keeping::Waiting]);
}

#[tokio::test]
async fn a_song_the_server_has_not_got_is_not_asked_for_again_when_the_app_is_back() {
    let folder = Folder::new("not-got");
    let keeps = keeps(&folder);
    keeps.links(1);
    *keeps.tap.failure.lock().unwrap() = Some(Error::NotFound);
    keeps.downloads.add(vec![song(1, None)]).unwrap();
    keeps.downloads.run().await;
    keeps.downloads.woke().unwrap();
    keeps.downloads.run().await;
    assert_eq!(keeps.now(), [Keeping::Failed { error: Error::NotFound }]);
}
