# Composer

Composer is an open-source, AI-native desktop music workstation. The flagship app is an Electron DAW with editable MIDI, deterministic AI previews, native project files, and local audio playback.

## Current capabilities

- Arrange MIDI and imported audio clips on a synchronized multitrack timeline
- Edit MIDI notes in the piano roll and preview changes before applying them
- Generate deterministic drums, bass, chords, and melodies locally or through the optional AI planner
- Open, save, autosave, and recover portable `.composer-project` folders
- Export MIDI or bounce the audible mix to WAV, and package unsigned macOS app, DMG, and ZIP builds

Editor shortcuts:

- `Space` — play or stop
- Trackpad/wheel — scroll the arrangement
- `Shift` + wheel — scroll horizontally
- Pinch or `Cmd/Ctrl` + wheel — zoom time around the pointer
- `Option/Alt` + wheel — resize track or piano-roll rows

## Local setup

Prerequisites: Node.js 20.19+ and npm.

```bash
npm install
npm run dev
```

`npm run dev` launches the Electron application through Nx and Electron Forge.

### OpenAI planner (optional)

The Composer panel can call an OpenAI intent planner from the Electron main process when `OPENAI_API_KEY` is set. Copy `.env.example` to `.env` and add your key:

```bash
cp .env.example .env
```

Optional environment variables:

- `OPENAI_MODEL` — override the default model (`gpt-5.4-mini`)
- `OPENAI_BASE_URL` — custom API base URL for proxies or compatible providers

The renderer never receives the key. Without one, Composer falls back to local keyword intent matching so the app remains usable offline.

## Projects

A Composer project is a portable folder:

```text
My Song.composer-project/
├── project.composer
└── assets/
```

Imported audio is copied into `assets/`, and the project document stores only validated relative paths.

## Commands

```bash
npm test
npm run typecheck
npm run lint
npm run smoke
npm run build        # unsigned local .app
npm run package:mac  # unsigned DMG and ZIP
```

The Nx project lives in `apps/desktop`. See `DESKTOP_SMOKE.md` for the manual parity and packaged-app checklist.

Creating a DMG requires macOS build tools and Python 3.8+ for the optional `appdmg` dependency. If an older Python appears first on `PATH`, install with `PYTHON=/usr/bin/python3 npm install`.
