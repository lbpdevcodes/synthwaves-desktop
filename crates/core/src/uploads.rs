use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use serde::Serialize;
use tokio::sync::Notify;

use crate::shelf::discard;
use crate::song_file::{SongFile, name_of};
use crate::storage::Storage;
use crate::store::Stored;
use crate::{Error, Synthwaves};

/// How far one file is.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Progress {
    Waiting,
    Sending { percent: u8 },
    Done { already_there: bool },
    Failed { error: Error },
}

/// One file, as the page may know it: never where it is.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Upload {
    pub id: u64,
    pub name: String,
    pub progress: Progress,
}

struct Row {
    upload: Upload,
    path: PathBuf,
    /// In storage already, and not filed yet.
    stored: Option<Stored>,
}

#[derive(Default)]
struct Line {
    rows: Vec<Row>,
    last_id: u64,
    running: bool,
    stopped: bool,
    /// Whether the app came back since the one on its way set out. Its line may be dead without a word.
    woke: bool,
}

/// Cloudflare takes at most 100 MB in one request on its Free and Pro plans.
const MOST_AT_ONCE: u64 = 100_000_000;

type Hear = dyn Fn(bool, &[Upload]) + Send + Sync;

/// The files on their way up. They go one at a time: the server makes a song's
/// album when it is missing, and two at once could make it twice.
pub struct Uploads {
    site: Arc<Synthwaves>,
    storage: Arc<dyn Storage>,
    most_at_once: u64,
    copies: bool,
    line: Mutex<Line>,
    stop: Notify,
    hear: Box<Hear>,
}

impl Uploads {
    /// `hear` is told whether files are on their way, and each one that changed.
    pub fn new(
        site: Arc<Synthwaves>,
        storage: Arc<dyn Storage>,
        hear: impl Fn(bool, &[Upload]) + Send + Sync + 'static,
    ) -> Self {
        Self {
            site,
            storage,
            most_at_once: MOST_AT_ONCE,
            copies: false,
            line: Mutex::default(),
            stop: Notify::new(),
            hear: Box::new(hear),
        }
    }

    /// Sends anything larger in parts.
    #[must_use]
    pub fn at_once_up_to(self, bytes: u64) -> Self {
        Self {
            most_at_once: bytes,
            ..self
        }
    }

    /// The files are copies made for the app alone, so each is deleted once it
    /// is filed or given up.
    #[must_use]
    pub fn of_copies(self) -> Self {
        Self { copies: true, ..self }
    }

    pub fn all(&self) -> Vec<Upload> {
        self.line().rows.iter().map(|row| row.upload.clone()).collect()
    }

    /// Puts files at the end of the line. `run` sends them.
    pub fn add(&self, paths: Vec<PathBuf>) {
        let mut line = self.line();
        let first = line.rows.len();
        for path in paths {
            line.last_id += 1;
            let upload = Upload {
                id: line.last_id,
                name: name_of(&path),
                progress: Progress::Waiting,
            };
            line.rows.push(Row {
                upload,
                path,
                stored: None,
            });
        }
        line.stopped = false;
        let new: Vec<_> = line.rows[first..].iter().map(|row| row.upload.clone()).collect();
        let going = line.running;
        drop(line);
        (self.hear)(going, &new);
    }

    /// Puts what failed back in the line, and lets a stopped one go on.
    pub fn retry(&self) {
        self.line().stopped = false;
        self.put_back(|_| true);
    }

    /// The app is back from where the system lets nothing run, and cuts every
    /// line. What that ended goes on, and what somebody stopped doesn't.
    pub fn woke(&self) {
        self.line().woke = true;
        self.put_back(|error| *error == Error::Offline);
    }

    /// Those that failed like this wait again.
    fn put_back(&self, like_this: impl Fn(&Error) -> bool) {
        let mut line = self.line();
        let mut again = Vec::new();
        for Row { upload, .. } in &mut line.rows {
            if matches!(&upload.progress, Progress::Failed { error } if like_this(error)) {
                upload.progress = Progress::Waiting;
                again.push(upload.clone());
            }
        }
        let going = line.running;
        drop(line);
        (self.hear)(going, &again);
    }

    /// The one on its way goes back to waiting.
    pub fn stop(&self) {
        self.line().stopped = true;
        self.stop.notify_waiters();
    }

    /// Gives them all up. When somebody signs out, the next person's library is not theirs.
    pub fn forget(&self) {
        self.stop();
        for row in std::mem::take(&mut self.line().rows) {
            self.done_with(&row.path);
        }
    }

    fn done_with(&self, file: &Path) {
        if self.copies {
            discard(file);
        }
    }

    /// Sends what waits, and what is added meanwhile. A second call leaves it
    /// to the first.
    pub async fn run(&self) {
        {
            let mut line = self.line();
            if line.running {
                return;
            }
            line.running = true;
        }
        loop {
            // Listening starts before the look at the line, so no stop falls between.
            let stop = self.stop.notified();
            let Some((id, path, stored)) = self.next() else {
                (self.hear)(false, &[]);
                return;
            };
            tokio::select! {
                sent = self.send(id, path.clone(), stored) => self.finish(id, &path, sent),
                () = stop => self.tell(id, Progress::Waiting),
            }
        }
    }

    /// The next one waiting. With none, the run is over, and that is settled
    /// under the same lock `add` takes, so nothing added is left behind.
    fn next(&self) -> Option<(u64, PathBuf, Option<Stored>)> {
        let mut line = self.line();
        let waiting = match line.stopped {
            true => None,
            false => line.rows.iter().find(|row| row.upload.progress == Progress::Waiting),
        };
        let next = waiting.map(|row| (row.upload.id, row.path.clone(), row.stored.clone()));
        line.running = next.is_some();
        line.woke = false;
        next
    }

    async fn send(&self, id: u64, path: PathBuf, stored: Option<Stored>) -> Result<bool, Error> {
        self.tell(id, Progress::Sending { percent: 0 });
        let song = tokio::task::spawn_blocking(move || SongFile::read(&path))
            .await
            .map_err(|_| Error::NotMusic)??;
        let stored = match stored {
            Some(stored) => stored,
            None => {
                let size = song.size.max(1);
                let percent = |sent: u64| u8::try_from(sent * 100 / size).unwrap_or(100).min(100);
                let sent = |sent| self.tell(id, Progress::Sending { percent: percent(sent) });
                let stored = self.site.store(&*self.storage, &song, self.most_at_once, &sent).await?;
                self.keep(id, Some(stored.clone()));
                stored
            }
        };
        self.site.file(&song, &stored).await
    }

    fn finish(&self, id: u64, path: &Path, sent: Result<bool, Error>) {
        match sent {
            Ok(created) => {
                self.done_with(path);
                let already_there = !created;
                self.tell(id, Progress::Done { already_there });
            }
            Err(Error::Offline) if self.line().woke => self.tell(id, Progress::Waiting),
            Err(error) => {
                match error {
                    // It may be the stored file that was refused, so the next try starts over.
                    Error::Refused { .. } | Error::Invalid { .. } | Error::NotFound => self.keep(id, None),
                    Error::SignedOut => self.line().stopped = true,
                    _ => {}
                }
                self.tell(id, Progress::Failed { error });
            }
        }
    }

    fn keep(&self, id: u64, stored: Option<Stored>) {
        if let Some(row) = self.line().rows.iter_mut().find(|row| row.upload.id == id) {
            row.stored = stored;
        }
    }

    fn tell(&self, id: u64, progress: Progress) {
        let (going, changed) = {
            let mut line = self.line();
            let going = line.running;
            // One that was forgotten has nobody to tell.
            let Some(row) = line.rows.iter_mut().find(|row| row.upload.id == id) else {
                return;
            };
            if row.upload.progress == progress {
                return;
            }
            row.upload.progress = progress;
            (going, row.upload.clone())
        };
        (self.hear)(going, &[changed]);
    }

    /// Nothing panics while it holds the lock, so a poisoned one is still whole.
    fn line(&self) -> MutexGuard<'_, Line> {
        self.line.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
