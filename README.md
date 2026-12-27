# synthwaves.fm for desktop

Your synthwaves library on macOS, Windows and Linux, built with Tauri 2, Rust and React.

It works with any [synthwaves](https://github.com/lbpdevcodes/synthwaves) server: type yours when you sign in, such as `music.example.com`. The server has to use HTTPS, unless it runs on the same computer, and keep its files in Cloudflare R2 or serve them itself.

## What it does

- Plays your songs, albums, playlists and videos, by mouse, keyboard or media keys.
- Edits playlists, songs, albums and artists, and uploads music.
- Keeps downloaded songs on the computer, to play without a connection.
- On a Mac, plays over AirPlay and floats a video over other apps.

## Download

[The newest release](https://github.com/lbpdevcodes/synthwaves-desktop/releases/latest) has a `.dmg` for macOS 13.3 or later, a `-setup.exe` for Windows, and an `.AppImage`, `.deb` and `.rpm` for Linux. The app updates itself, except from a `.deb` or `.rpm`. The Windows and Linux builds are untested, and Windows warns that the installer is unsigned.

## Build

Needs Node 24, Rust stable and [Tauri's system libraries](https://tauri.app/start/prerequisites/).

```bash
npm ci
npm run tauri dev
```

See `CLAUDE.md` for how it is put together.

## License

MIT. See `LICENSE`.
