<p align="center">
  <img src="docs/assets/social.png" alt="Composer — AI-native desktop music workstation" width="100%" />
</p>

<p align="center">
  <strong>An open-source, AI-native desktop music workstation.</strong><br />
  Arrange MIDI and audio, edit in a piano roll, generate ideas with AI, and keep everything in portable project folders.
</p>

<p align="center">
  <a href="#quick-start"><img src="https://img.shields.io/badge/quick_start-npm_run_dev-0a0b0d?style=flat-square" alt="Quick start" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-0a0b0d?style=flat-square" alt="MIT License" /></a>
  <a href="#local-setup"><img src="https://img.shields.io/badge/node-%3E%3D20.19-0a0b0d?style=flat-square" alt="Node.js 20.19+" /></a>
  <a href="CONTRIBUTING.md"><img src="https://img.shields.io/badge/contributions-welcome-0a0b0d?style=flat-square" alt="Contributions welcome" /></a>
</p>

---

## Why Composer

Most AI music tools are one-shot generators. Composer is a **real DAW shell** you can stay in: timeline, piano roll, local playback, and project files — with AI that proposes editable MIDI instead of opaque audio blobs.

- **Deterministic previews** — hear ideas before you commit them
- **Editable MIDI** — drums, bass, chords, and melodies land as notes you can tweak
- **Portable projects** — `.composer-project` folders travel with their assets
- **Works offline** — local intent matching when no API key is set

## Features

| Area | What you get |
| --- | --- |
| **Arrangement** | Multitrack timeline for MIDI and imported audio, kept in sync |
| **Piano roll** | Note-level editing with preview-before-apply |
| **AI / local generate** | Drums, bass, chords, melodies — local or via the optional OpenAI planner |
| **Projects** | Open, save, autosave, and recover portable `.composer-project` folders |
| **Export** | MIDI out, WAV bounce, plus unsigned macOS `.app` / DMG / ZIP builds |

### Editor shortcuts

| Shortcut | Action |
| --- | --- |
| `Space` | Play or stop |
| Trackpad / wheel | Scroll the arrangement |
| `Shift` + wheel | Scroll horizontally |
| Pinch or `Cmd/Ctrl` + wheel | Zoom time around the pointer |
| `Option/Alt` + wheel | Resize track or piano-roll rows |

> **Screenshots coming soon.** When you have UI captures, drop them in [`docs/assets/`](docs/assets/) as `arrangement.png`, `piano-roll.png`, etc. — the README is ready for them.

## Quick start

**Prerequisites:** Node.js 20.19+ and npm.

```bash
npm install
npm run dev
```

`npm run dev` launches the Electron app through Nx and Electron Forge.

### OpenAI planner (optional)

The Composer panel can call an OpenAI intent planner from the Electron main process when `OPENAI_API_KEY` is set:

```bash
cp .env.example .env
```

Optional overrides:

- `OPENAI_MODEL` — default `gpt-5.4-mini`
- `OPENAI_BASE_URL` — proxies or compatible providers

The renderer never receives the key. Without one, Composer falls back to local keyword intent matching so the app stays usable offline.

## Projects

A Composer project is a portable folder:

```text
My Song.composer-project/
├── project.composer
└── assets/
```

Imported audio is copied into `assets/`. The project document stores only validated relative paths.

## Commands

```bash
npm test
npm run typecheck
npm run lint
npm run smoke
npm run build        # unsigned local .app
npm run package:mac  # unsigned DMG and ZIP
```

The Nx app lives in `apps/desktop`. See [`DESKTOP_SMOKE.md`](DESKTOP_SMOKE.md) for the manual parity and packaged-app checklist.

Creating a DMG requires macOS build tools and Python 3.8+ for the optional `appdmg` dependency. If an older Python appears first on `PATH`:

```bash
PYTHON=/usr/bin/python3 npm install
```

## Contributing

Ideas, bugs, and PRs are welcome. See [`CONTRIBUTING.md`](CONTRIBUTING.md) and the [`Code of Conduct`](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE) © newyorkcompute
