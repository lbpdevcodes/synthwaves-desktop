# synthwaves-tauri

synthwaves.fm for macOS, Windows and Linux: a Tauri 2 app that replaces the Swift
Mac app. The API is `../synthwaves-api`, public as
https://github.com/lbpdevcodes/synthwaves.

## Project management

The maintainer's board and working rules live outside this repo. On a machine without
them, the import below is skipped.

@~/software/synthwaves-ops/desktop/CLAUDE.md

- Commits and code comments name cards as `SYN-n`. The board is private.
- Put no account detail or other private fact in this repo.

## Commands

```bash
npm run tauri dev                  # the app, on the server you sign in to
VITE_SCENES=1 npm run tauri dev    # the same window on the pretend server: no account, nothing written
VITE_SCENES=1 npx vite             # the page alone on http://localhost:1450, for any browser, a hidden one too
npm test                           # the page, in jsdom
cargo test --workspace             # the core and the shell
npm run check && npm run lint      # types; Prettier, ESLint, rustfmt and Clippy
npm run tauri build                # installers for this system
```

There is no staging server: the real one is the user's own library. Try things on
the pretend server first.

## Architecture

- **`crates/core`** knows a synthwaves server and nothing of Tauri, so a phone app can use
  it: signing in (`POST /session`), the session, `/web/*`, media links and covers.
  Its tests run against a pretend server (`tests/support`).
  - Any server will do. `Home` is its address, read as it was typed: HTTPS only, except on
    this computer. Before a password is sent, `/rest/ping.view` has to say it is synthwaves.
  - A session and its server are one `SignIn`, kept as one entry in the password store, so
    neither is ever used with another's. An entry with no server is from before SYN-205 and
    means synthwaves.fm.
  - The session goes only to `/web/…` on the home server. `address` checks the
    address after it is joined.
  - A song or video plays from R2, whoever's account, or from the server itself. The page's
    policy can't know the server when it is built, so its `media-src` is any `https:`, and
    `stream` is what checks a link. An upload's link is checked the same way (`keeps_files`).
  - `/api/v1` takes a token, not the session. The core trades one for the other, keeps the
    token in memory, and lets the page reach only what it edits (`EDITABLE`). The rest of
    `/api/v1` hands out secrets.
  - Downloads (`downloads.rs`, and `shelf.rs` for the files) come one at a time, each server's in a
    folder of its own. `downloads.json` lists the songs, wanted ones too, so they go on at the next
    launch. A file is named by its song's id, comes as `<id>.part`, and its cover is beside it.
    Signing out stops them and deletes nothing. What the page edits or deletes goes to the queue and
    the downloads together (`revise` in `editing/library-edits.ts`).
  - Uploads (`uploads.rs`) do what the API repo's `bin/import_music` does: read the tags
    (`song_file.rs`), send the file from the disk to storage by a signed link (`storage.rs`), then
    file it at `/api/import/tracks`. `POST /api/v1/tracks` would leave it untagged until somebody
    runs `synthwaves process`. They go one at a time, because the server makes a missing album
    and two at once could make it twice.
  - A file over 100 MB goes in parts (`store.rs`), since Cloudflare takes no more in one
    request. The server says how big a part is. One that is dropped goes again, three times
    in all, and then the server throws the upload away. Stopping leaves its parts in storage.
  - `Http` never follows a redirect: where a song's redirect leads is the answer.
    Every write sends `Origin`, which the server's `csrf()` asks for.
- **`src-tauri`** is the window, the menu, the password store, covers and commands. A
  command is named in three places: `lib.rs`, `build.rs`, `capabilities/main.json`.
  - `lib.rs` is the app for every system, and `main.rs` only starts it on a computer. The updater, the
    menu, the single instance, the kept window and dropped files are `#[cfg(desktop)]`.
  - `keyring` picks no store on iOS, so `secrets.rs` asks the Keychain there itself, for an entry that
    can be read while the phone is locked.
  - `uploads.rs` opens the file chooser and takes files dropped on the window. The page
    (`frame/uploads.tsx`) hears names and progress, never a path.
  - `downloads.rs` keeps songs in the app's own local data folder, under `downloads/`. The page asks
    for a song's bytes (`downloaded`) and plays them from memory (`player/song-links.ts`), since no
    custom address plays sound alike in every web view. The type follows the bytes.
- **`src`** is the page (React). `lib/server.ts` says what it needs from outside,
  `lib/tauri.ts` is the only file that talks to Tauri, and `scenes/fake.ts` is the
  pretend server.
  - The page never holds the session or a password after sign-in.
  - `player/deck.ts` works the one `<audio>` element. A song's link lasts five
    minutes, so it is asked for when the song is to be heard, and again, from the
    same place, when it runs out.
  - `frame/` is the window: sidebar, toolbar, queue and player bar. `useActions` in
    `frame.tsx` is the one list of what a key or a menu item does. A new action is
    named in `lib/shortcuts.ts`, there, and in `src-tauri/src/menu.rs`.
  - Keys: each page has one `main` list, which takes the focus when it opens. A list
    or grid is one Tab stop, and the arrows move inside it (`components/song-table.tsx`,
    `components/tile-grid.tsx`). A field somebody types in keeps its keys.
  - An open video (`pages/video.tsx`, `player/use-film.ts`) takes the keys, the menu's Play,
    Next and Previous, and the media keys until it closes (`player/film-controls.ts`). Its
    place is saved every ten seconds, on pause and on close. Quitting while it plays can
    lose up to ten seconds. The music's volume is the video's too.
    `player/full-screen.tsx` sits in the frame, so the next episode keeps the whole screen.
  - AirPlay (`player/airplay.ts`) and picture in picture (`player/picture.ts`) are the web view's own,
    with no Rust. Both must be asked for right in the click or key, with nothing awaited before. The
    floating window has its own buttons, so its state comes from events. It ends with its episode,
    since the next is another element, which may not float by itself.
  - The videos page (`pages/videos.tsx`, its rules in `lists/videos.ts`) keeps what is wanted and
    which page in the address, and the order in localStorage. A page is a step for Back, a filter
    isn't. The server sends the whole list. One from before SYN-214 says no genres or dates, and the
    page leaves those choices out.
  - Now Playing (`frame/now-playing.tsx`, ⌘0 or the cover) lies over the page, above the
    player bar, whose seek line is its horizon. Going anywhere closes it.
  - A phone or an iPad (`lib/window.ts`; `styles.css` asks the same in its `touch` and `compact`
    variants, and `short` is a phone on its side). Under a finger a tap plays, holding or ⋯ opens the menu (`use-long-press.ts`), and a
    handle moves a playlist's row. In a small window `frame/tabs.tsx` and `pages/library.tsx` stand in
    for the sidebar, the player is small until Now Playing opens, and lists don't sort. `isMac` is
    never true there: keys go by `hasCommandKey`.
  - Albums, artists, playlists and videos are covers or rows, by one choice for all four (`lists/view.ts`,
    the switch in `components/list-title.tsx`). Both are `TileGrid`, a list being one column of it, so
    focus, keys, menus and Back are the same. What a row says in columns is a tile's `facts`
    (`components/tiles.tsx`). The page hands `view` down, and a shelf that gets none stays covers.
  - `lists/` is what a song list can do, as plain logic: sort, choose several rows, find
    by letters, match what is typed in ⌘K (`frame/jump.tsx`). A right click opens
    `components/song-menu.ts`, which acts on every chosen song.
  - `editing/` changes the library through `/api/v1`. `over-the-page.tsx` holds the one dialog
    that is open and the word that says how an edit went. A playlist's songs are moved and
    taken out by entry (`entries.ts`), never by song, since a playlist can hold one twice. The
    entries are read first and must match what is shown, or nothing is done. Edits made while
    one is on its way go together after it (`playlist-rows.ts`).
  - A form for a song, album or artist (`editing/*-dialogs.tsx`) reads it first (`reading.tsx`)
    and sends only the fields that changed (`drafts.ts`). The server moves a song whenever it is
    sent an artist or album, even the ones it has: a guest's song would leave its album. A save
    in several steps (genres, a cover) goes on from where it stopped.
  - After an edit every list with music is read again, and `player.revise` renames or drops the
    queue's own copies (`library-edits.ts`).
  - Delete and Backspace only ever take songs out of a playlist. Deleting from the library is a
    menu item, since the audio file goes for good.
  - `frame/places.ts` remembers each page's scroll, chosen rows and order, so Back finds them.
    `main` is keyed by path, because a new list would otherwise inherit the old scroll.
  - The queue, pins, volume, repeat, sidebar width, covers or rows, and last server are kept in localStorage.
    Ids mean nothing on another server, so signing in to one drops the queue and pins
    (`lib/last-server.ts`). A cover's address names its server, for the web view's cache.
  - The other modules in `player/`, and `scheme.css`, came from `../synthwaves-api/web`.

## Releases

- **A release is started by hand:** `gh workflow run Release`, or Run workflow on the Actions
  tab. It tests, builds and signs what is on `main` for each system, and publishes to GitHub
  Releases together or not at all (`.github/workflows/release.yml`).
- A pull request is tested on Linux only (`ci.yml`), so trouble that only Windows or a Mac
  has shows at the next release.
- The version is Cargo.toml's first two numbers and the number of the release run, so nobody
  raises it by hand (`scripts/release-config.ts`).
- Installed copies read `latest.json` from the newest release (`scripts/latest.ts`). They
  fetch a newer version when they open, and refuse one that wasn't signed with our key for
  the version it says (`src-tauri/src/updates.rs`). Nothing restarts until somebody presses
  Restart to update (`frame/update-offer.tsx`), which is there signed out too, since an
  update may be what mends signing in.
- A `.deb` or `.rpm` is updated by hand. On Linux only the AppImage updates itself.
- The AppImage carries GStreamer's plugins (`bundleMediaFramework`), taken from what the release
  machine has installed. Without them WebKit crashes at the first song on any system that isn't laid
  out like Ubuntu. `scripts/can-play` checks for them before anything is published.
- The secrets belong to the `release` environment, which only `main` can use.
- Losing the update key means installed copies can never be updated again.

## Found out on a Mac (SYN-192)

- `navigator.mediaSession` in the web view reaches Now Playing and the media keys,
  hidden window included. No Rust code is needed for them.
- Music plays on, and moves to the next song, with the window hidden. Timers in a
  hidden page slow to about one every three seconds.
- WebKit leaves a `<track>` that a script added switched off, `default` or not: set
  its `mode`.
- macOS ignores media commands sent by a script (`MRMediaRemoteSendCommand`). Test
  with real key events, and a native player as a control.

## Found out while building the frame (SYN-193)

- StrictMode runs every effect's clean-up once at the start, in dev only. A router
  disposed there never hears Back. The tests mount the app in StrictMode too.
- jsdom draws every row at once, where a real page draws them after it is measured.
  Check focus and scrolling in WebKit as well.
- Music plays on, and moves to the next song, with another app in front.
- Real keys sent to the app arrive only while its window is in front.

## iPhone and iPad

- `tauri.ios.conf.json` and `Info.ios.plist` are for iOS alone: the Swift app's bundle id, which this
  takes over, and a version and build number (`bundleVersion`) of its own. App Store Connect takes a
  build number once for each version.
- `npx tauri ios build --export-method app-store-connect` makes the App Store's build, signed with an App
  Store Connect key named by `APPLE_API_KEY`, `APPLE_API_ISSUER` and `APPLE_API_KEY_PATH`. `xcrun altool
--validate-app` has Apple look at it before it is uploaded.
- `gen/apple` is made by `xcodegen` from its `project.yml`, and a file added there goes in that first:
  `PrivacyInfo.xcprivacy` says which of the system's guarded calls the app makes, and why.
- `npx tauri ios build --debug --export-method debugging` builds and signs it, and `xcrun devicectl
device install app` puts it on a phone. The archive once ended in `Abort trap: 6` and worked the
  next time.
- `Info.ios.plist` has to declare `UIApplicationSceneManifest`. Without it iOS gives a phone on its side
  the notch and home bar of one held upright, and `env(safe-area-inset-*)` is wrong.
- `xcrun devicectl device orientation set -d <simulator> ll` turns a simulator on its side.
- `tauri ios dev` won't use a simulator whose version isn't the SDK's. It opens Xcode and waits, and
  `xcodebuild -destination id=…` builds against it meanwhile.
- On a locked iPhone the next song starts by itself. Not yet tried: a long time locked, a link that
  ran out, and a phone call.
- iOS lets nothing run while the app is away, unless music plays, and cuts downloads and uploads.
  Back in front, `go_on` in `lib.rs` has them go on (`woke` in the core). What somebody stopped stays
  stopped.
- The file chooser hands over copies. Each is deleted once it is filed or given up (`of_copies`), and
  what a closed app left goes at the next launch. A person's own file is never deleted.
- The app updates over the Swift one. `swift_app.rs` finds what that left. Its password in the Keychain
  and its caches go at the first launch. Its downloads move by song id (`old_downloads.rs` in the core)
  once somebody signs in to the server they came from, and the server's address in the Keychain goes
  after them. Then the server says what the old list didn't know: covers, loudness, new names.
- iOS remembers a window by the name the Swift app gave it, `Default Configuration`. `Info.ios.plist` has
  to declare that name with tao's class, or the screen stays black after the update.
- An update is tried with both apps under `lbpdev.synthwaves-fm`: the Swift one first, then this one
  over it. Do it again when tao is raised, since the plist names a class of its own.
  `tauri ios dev --config` with another id also writes that id into `gen/apple`.
- To try the shell without an account, sign in to a pretend server on `http://localhost`, which a
  simulator shares with the Mac.

## Traps

- Playwright's WebKit is close to a Mac's web view, but has no menu bar, no Tauri and
  no media keys.

- Windows and Linux have never been run. Linux was built and tested in a Debian
  container, and CI builds and tests all three systems.
- The bundle id is `fm.synthwaves.desktop` while the Swift app is still in use. The
  release that replaces it takes over the Swift app's id (SYN-190, step 6).
- Port 1450, because 1430 is another project's.

## Found out while building the video player (SYN-197)

- WebKit sends a `timeupdate` at 0 while a renewed link loads. Taken as the place, it
  would start the video over and save that.
- WebKit on a Mac doesn't focus a button when it is clicked, but other web views do. A
  control that hides then takes the focus with it, so the video takes it back.

## Found out about AirPlay and picture in picture (SYN-212)

- WebKit reports a speaker only once an element has something loaded, and says there is none for a
  moment each time a new link loads. Hence the wait in `useAirPlay`.
- A floating video goes on floating when its `src` changes. Leaving the page ends it.
- Leaving picture in picture pauses a video whose window can't be seen, and not one that can.
- Playwright's WebKit never offers AirPlay. The tests play its part.

## Found out while building the editing (SYN-198)

- Tab in WebKit on a Mac passes over buttons, so a dialog moves the focus itself.
- `cancelQueries` puts the old data back a moment later. Pass `revert: false` when new data
  is written straight after it.
- Rows are dragged with mouse events. A row's `mousedown` is prevented, to keep the focus on
  its table, and an HTML drag would never start.
- `<input type="file">` needs no plugin: wry opens the system's file chooser on a Mac. Read in
  its source, not yet tried in the app. A cover's bytes go to the `set_cover` command as they are, never a path.
- The network gives up after 30 silent seconds, an upload's own time included, so a cover is
  at most 10 MB.
