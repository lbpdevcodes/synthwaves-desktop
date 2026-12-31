//! Songs kept on this computer, to hear with no connection.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use serde::Serialize;
use tokio::sync::Notify;

use crate::old_downloads::{OldDownloads, songs_of};
use crate::shelf::{File, Listed, Shelf, Song, Sound, discard};
use crate::storage::Source;
use crate::{Error, Home, Media, Picture, Synthwaves};

/// How far one song is.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Keeping {
    Waiting,
    Coming { percent: u8 },
    Kept { size: u64 },
    Failed { error: Error },
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Download {
    pub song: Song,
    pub keeping: Keeping,
}

/// Whether songs are coming, each one that changed, and those no longer here.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct DownloadNews {
    pub going: bool,
    pub downloads: Vec<Download>,
    pub gone: Vec<i64>,
}

/// What isn't on the shelf's list: how the one coming goes, and what failed since the app opened.
#[derive(Default)]
struct Line {
    open: Option<(Home, Shelf)>,
    coming: Option<(i64, u8)>,
    failed: Vec<(i64, Error)>,
    running: bool,
    stopped: Option<Halt>,
    /// Whether the app came back since the one coming set out. Its line may be dead without a word.
    woke: bool,
    /// Counts the sign-outs. A run belongs to one visit, and ends with it.
    visit: u64,
}

/// Why nothing more is fetched for now.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Halt {
    Offline,
    /// Somebody stopped it, or the next one would fail as well.
    UntilAsked,
}

type Hear = dyn Fn(DownloadNews) + Send + Sync;

/// They come one at a time, each server's in a place of its own: ids mean
/// nothing on another. Signing out leaves them where they are.
pub struct Downloads {
    site: Arc<Synthwaves>,
    source: Arc<dyn Source>,
    root: PathBuf,
    old: Option<OldDownloads>,
    line: Mutex<Line>,
    /// Held while news is read and told, so an older one never comes after a newer.
    telling: Mutex<()>,
    stop: Notify,
    hear: Box<Hear>,
}

impl Downloads {
    pub fn new(
        site: Arc<Synthwaves>,
        source: Arc<dyn Source>,
        root: PathBuf,
        hear: impl Fn(DownloadNews) + Send + Sync + 'static,
    ) -> Self {
        Self {
            site,
            source,
            root,
            old: None,
            line: Mutex::default(),
            telling: Mutex::default(),
            stop: Notify::new(),
            hear: Box::new(hear),
        }
    }

    /// Brings in what the Swift app kept, once somebody signs in to the server it came from.
    pub fn taking_over(mut self, old: OldDownloads) -> Self {
        self.old = Some(old);
        self
    }

    pub fn all(&self) -> Result<Vec<Download>, Error> {
        self.on_shelf(|line| Ok(line.all().collect()))
    }

    /// Asks for songs. One that failed is tried again. `run` fetches them.
    pub fn add(&self, songs: Vec<Song>) -> Result<(), Error> {
        self.change(|line| {
            line.stopped = None;
            let mut ids = Vec::new();
            for song in songs {
                ids.push(song.id);
                line.failed.retain(|(id, _)| *id != song.id);
                let shelf = line.shelf()?;
                if !shelf.songs.iter().any(|one| one.song.id == song.id) {
                    shelf.songs.push(Listed {
                        song,
                        file: None,
                        sketched: false,
                    });
                }
            }
            line.shelf()?.save()?;
            Ok(ids)
        })
    }

    /// Tries what failed once more, and lets stopped ones go on.
    pub fn again(&self) -> Result<(), Error> {
        self.change(|line| {
            line.stopped = None;
            Ok(line.failed.drain(..).map(|(id, _)| id).collect())
        })
    }

    /// The app is back from where the system lets nothing run, and cuts every
    /// line. What that ended goes on, and what somebody stopped doesn't.
    pub fn woke(&self) -> Result<(), Error> {
        self.change(|line| {
            line.woke = true;
            line.stopped = line.stopped.filter(|halt| *halt != Halt::Offline);
            let dropped = line.failed.extract_if(.., |(_, error)| *error == Error::Offline);
            Ok(dropped.map(|(id, _)| id).collect())
        })
    }

    pub fn stop(&self) {
        self.line().stopped = Some(Halt::UntilAsked);
        self.stop.notify_waiters();
    }

    pub fn remove(&self, ids: &[i64]) -> Result<(), Error> {
        let on_its_way = self.on_shelf(|line| {
            line.failed.retain(|(id, _)| !ids.contains(id));
            line.shelf()?.remove(ids)?;
            Ok(line.coming.is_some_and(|(id, _)| ids.contains(&id)))
        })?;
        if on_its_way {
            self.stop.notify_waiters();
        }
        self.tell(ids);
        Ok(())
    }

    /// Songs that were edited. Those that aren't here are nothing to it.
    pub fn revise(&self, songs: Vec<Song>) -> Result<(), Error> {
        self.change(|line| {
            let shelf = line.shelf()?;
            let mut ids = Vec::new();
            for song in songs {
                if let Some(listed) = shelf.songs.iter_mut().find(|one| one.song.id == song.id) {
                    ids.push(song.id);
                    listed.song = song;
                }
            }
            if !ids.is_empty() {
                shelf.save()?;
            }
            Ok(ids)
        })
    }

    /// Reads the whole file, so not from an async task.
    pub fn sound(&self, id: i64) -> Result<Sound, Error> {
        let (place, content_type) = self.on_shelf(|line| line.shelf()?.sound(id))?;
        let bytes = std::fs::read(place).map_err(|_| Error::FileGone)?;
        Ok(Sound { content_type, bytes })
    }

    pub fn cover(&self, id: i64) -> Option<Picture> {
        self.on_shelf(|line| Ok(line.shelf()?.cover(id))).ok()?
    }

    /// Signing out: nothing more comes, and what is here stays on the disk.
    pub fn close(&self) {
        let mut line = self.line();
        *line = Line {
            visit: line.visit + 1,
            ..Line::default()
        };
        drop(line);
        self.stop.notify_waiters();
    }

    /// Fetches what waits, and what is added meanwhile. A second call leaves
    /// it to the first.
    pub async fn run(&self) {
        let visit = {
            let mut line = self.line();
            if std::mem::replace(&mut line.running, true) {
                return;
            }
            line.visit
        };
        let mut running = Running(Some((self, visit)));
        let mut looked_for = BTreeSet::new();
        self.fill_in(visit).await;
        loop {
            // Listening starts before the look at the line, so no stop falls between.
            let stop = self.stop.notified();
            self.fetch_covers(visit, &mut looked_for).await;
            let Some((id, to)) = self.next(visit) else {
                break;
            };
            let came = tokio::select! {
                came = self.fetch(id, to.clone()) => Some(came),
                () = stop => None,
            };
            self.finish(visit, id, &to, came);
        }
        // Another run may have begun since the line was found empty.
        running.0 = None;
    }

    /// The next one waiting. With none, the run is over, and that is settled
    /// under the same lock `add` takes, so nothing added is left behind.
    fn next(&self, visit: u64) -> Option<(i64, PathBuf)> {
        let next = self.on_visit(visit, |line| {
            let first = line.listed().find(|one| line.keeping(one) == Keeping::Waiting);
            let id = first.map(|one| one.song.id).filter(|_| line.stopped.is_none());
            line.running = id.is_some();
            line.woke = false;
            line.coming = id.map(|id| (id, 0));
            id.map(|id| Ok((id, line.shelf()?.coming(id)))).transpose()
        });
        let next = next.ok()?;
        self.tell(next.as_ref().map(|(id, _)| *id).as_slice());
        next
    }

    async fn fetch(&self, id: i64, to: PathBuf) -> Result<File, Error> {
        let link = self.site.stream(Media::Song(id)).await?;
        let came = |came: u64, all: Option<u64>| {
            // In steps, since the page draws each one.
            let percent = came * 20 / all.unwrap_or(0).max(came).max(1) * 5;
            // How much there is isn't always told, and then nothing is known until the end.
            if all.is_some() {
                self.came(id, u8::try_from(percent).unwrap_or(100));
            }
        };
        let got = self.source.get(link, &to, &came).await?;
        Ok(File {
            size: got.size,
            // What nearly every song is, for a server that doesn't say.
            content_type: got.content_type.unwrap_or_else(|| "audio/mpeg".into()),
        })
    }

    fn came(&self, id: i64, percent: u8) {
        let mut line = self.line();
        if line.coming.is_some_and(|coming| coming != (id, percent)) {
            line.coming = Some((id, percent));
            drop(line);
            self.tell(&[id]);
        }
    }

    /// Takes in what came of one, or puts it back when it was stopped or cut off.
    fn finish(&self, visit: u64, id: i64, to: &Path, came: Option<Result<File, Error>>) {
        let settled = self.on_visit(visit, |line| {
            line.coming = None;
            let cut_off = line.woke && matches!(came, Some(Err(Error::Offline)));
            let Some(came) = came.filter(|_| !cut_off) else {
                discard(to);
                return Ok(());
            };
            if let Err(error) = came.and_then(|file| line.shelf()?.keep(id, file)) {
                discard(to);
                // The rest would fail alike.
                match error {
                    Error::Offline => line.stopped = line.stopped.or(Some(Halt::Offline)),
                    Error::SignedOut | Error::NoRoom => line.stopped = Some(Halt::UntilAsked),
                    _ => {}
                }
                line.failed.push((id, error));
            }
            Ok(())
        });
        match settled {
            Ok(()) => self.tell(&[id]),
            // Signed out meanwhile, and there is nobody to tell.
            Err(_) => discard(to),
        }
    }

    /// Asks the server for the songs another app wrote down, by album: their covers, how loud they
    /// are, and names as they are now. One it doesn't have any more stays as it was.
    async fn fill_in(&self, visit: u64) {
        let albums = self.on_visit(visit, |line| {
            let sketched = line.listed().filter(|one| one.sketched);
            let albums: BTreeSet<_> = sketched.filter_map(|one| one.song.album()).collect();
            Ok(albums)
        });
        for album in albums.unwrap_or_default() {
            let songs = match self.site.read(&format!("/web/albums/{album}")).await {
                Ok(answer) => songs_of(&answer),
                Err(Error::NotFound) => Vec::new(),
                // It is asked at another run.
                Err(Error::Offline | Error::SignedOut) => return,
                Err(_) => continue,
            };
            let told = self.on_visit(visit, |line| line.shelf()?.fill_in(album, songs));
            if let Ok(ids) = told {
                self.tell(&ids);
            }
        }
    }

    /// Best effort: a song without its picture is still a song, and it is
    /// asked for again at the next run.
    async fn fetch_covers(&self, visit: u64, looked_for: &mut BTreeSet<i64>) {
        let missing = self.on_visit(visit, |line| Ok(line.shelf()?.missing_covers()));
        for id in missing.unwrap_or_default() {
            if !looked_for.insert(id) {
                continue;
            }
            if let Ok(cover) = self.site.cover(id).await {
                let _ = self.on_visit(visit, |line| line.shelf()?.keep_cover(id, &cover));
            }
        }
    }

    /// Does something to the songs, and tells of those it says it changed.
    fn change(&self, act: impl FnOnce(&mut Line) -> Result<Vec<i64>, Error>) -> Result<(), Error> {
        let ids = self.on_shelf(act)?;
        self.tell(&ids);
        Ok(())
    }

    /// Tells how these are now, and whether songs are coming.
    fn tell(&self, ids: &[i64]) {
        let _telling = self.telling.lock().unwrap_or_else(PoisonError::into_inner);
        let news = {
            let line = self.line();
            let changed = |one: &&Listed| ids.contains(&one.song.id);
            let downloads: Vec<_> = line.listed().filter(changed).map(|one| line.download(one)).collect();
            let here = |id: &&i64| downloads.iter().any(|one| one.song.id == **id);
            let gone = ids.iter().filter(|id| !here(id)).copied().collect();
            DownloadNews {
                going: line.running,
                downloads,
                gone,
            }
        };
        (self.hear)(news);
    }

    /// The same for a run, as long as nobody signed out since it began.
    fn on_visit<T>(&self, visit: u64, act: impl FnOnce(&mut Line) -> Result<T, Error>) -> Result<T, Error> {
        let mut line = self.line();
        if line.visit != visit {
            return Err(Error::SignedOut);
        }
        act(&mut line)
    }

    /// Works on the shelf of the server signed in to, opening it if it isn't.
    fn on_shelf<T>(&self, act: impl FnOnce(&mut Line) -> Result<T, Error>) -> Result<T, Error> {
        let home = self.site.signed_in()?.ok_or(Error::SignedOut)?;
        let mut line = self.line();
        if line.open.as_ref().is_none_or(|(open, _)| *open != home) {
            line.failed.clear();
            line.stopped = None;
            let mut shelf = Shelf::open(&self.root, &home)?;
            if let Some(old) = self.old.as_ref().filter(|old| old.are_from(&home)) {
                // What couldn't move is still there, and is tried again at the next opening.
                let _ = old.move_to(&mut shelf);
            }
            line.open = Some((home.clone(), shelf));
        }
        act(&mut line)
    }

    /// Nothing panics while it holds the lock, so a poisoned one is still whole.
    fn line(&self) -> MutexGuard<'_, Line> {
        self.line.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl Line {
    fn shelf(&mut self) -> Result<&mut Shelf, Error> {
        self.open.as_mut().map(|(_, shelf)| shelf).ok_or(Error::SignedOut)
    }

    fn listed(&self) -> impl Iterator<Item = &Listed> {
        self.open.iter().flat_map(|(_, shelf)| &shelf.songs)
    }

    fn all(&self) -> impl Iterator<Item = Download> {
        self.listed().map(|one| self.download(one))
    }

    fn download(&self, listed: &Listed) -> Download {
        Download {
            song: listed.song.clone(),
            keeping: self.keeping(listed),
        }
    }

    fn keeping(&self, Listed { song, file, .. }: &Listed) -> Keeping {
        if let Some(file) = file {
            return Keeping::Kept { size: file.size };
        }
        match self.coming {
            Some((id, percent)) if id == song.id => return Keeping::Coming { percent },
            _ => {}
        }
        match self.failed.iter().find(|(id, _)| *id == song.id) {
            Some((_, error)) => Keeping::Failed { error: error.clone() },
            None => Keeping::Waiting,
        }
    }
}

/// Says the run is over when its task is dropped halfway.
struct Running<'a>(Option<(&'a Downloads, u64)>);

impl Drop for Running<'_> {
    fn drop(&mut self) {
        if let Some((downloads, visit)) = self.0 {
            // Signed out meanwhile, it is over already.
            let _ = downloads.on_visit(visit, |line| {
                line.running = false;
                line.coming = None;
                Ok(())
            });
        }
    }
}
