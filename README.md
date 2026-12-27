# synthwaves.fm for desktop

Your synthwaves library on macOS, Windows and Linux, built with Tauri 2, Rust and React.

It works with any [synthwaves](https://github.com/lbpdevcodes/synthwaves) server: type yours when you sign in, such as `music.example.com`. The server has to use HTTPS, unless it runs on the same computer, and keep its files in Cloudflare R2 or serve them itself.

Needs Node 24, Rust stable and [Tauri's system libraries](https://tauri.app/start/prerequisites/).

```bash
npm ci
npm run tauri dev
```

macOS 13.3 or later. The Linux build compiles but has not been run yet, and the Windows one has not been compiled. See `CLAUDE.md` for how it is put together.

## License

MIT. See `LICENSE`.
