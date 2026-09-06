<p align="center">
  <img src="docs/assets/social.png" alt="Composer, an AI-native desktop music workstation" width="100%" />
</p>

<p align="center">
  <strong>AI-native desktop music workstation</strong><br />
  Arrange MIDI and audio on a timeline, edit notes in a piano roll, generate ideas with AI, and save work in portable project folders.
</p>

<p align="center">
  <a href="#quick-start"><img src="https://img.shields.io/badge/quick_start-npm_run_dev-0a0b0d?style=flat-square" alt="Quick start" /></a>
  <a href="#quick-start"><img src="https://img.shields.io/badge/node-%3E%3D20.19-0a0b0d?style=flat-square" alt="Node.js 20.19+" /></a>
</p>

---

## Why Composer

A lot of AI music tools are one-shot generators: you get a clip, and then you're stuck. Composer is a desktop DAW you can stay inside. It has a timeline, piano roll, local playback, and project files. When generation is involved, it proposes editable MIDI instead of audio you can't open up and change.

- Deterministic previews: hear ideas before you commit them
- Editable MIDI: drums, bass, chords, and melodies come back as notes you can tweak
- Portable projects: `.composer-project` folders keep the document and assets together
- Offline-friendly: local MIDI generators and keyword intent matching when OpenAI is not configured

## Features

| Area | What you get |
| --- | --- |
| Arrangement | Multitrack timeline for MIDI and imported audio, kept in sync |
| Piano roll | Note-level editing with preview before apply |
| Track effects | Per-track EQ, compressor, and reverb inserts with bypass and reset |
| Track automation | Volume/pan lanes in the clip row: show lane, add at playhead, double-click to add, drag and keyboard nudge, undoable edits |
| AI / local generate | Drums, bass, chords, and melodies locally; unified Composer chat and the optional OpenAI planner when configured |
| Projects | Open, save, autosave, and recover portable `.composer-project` folders |
| Export | MIDI out, WAV bounce, and unsigned macOS `.app` / DMG / ZIP builds |
| Recording | Record audio or MIDI from the playhead into new clips on the selected track |

### Recording

1. Select an audio track to record audio, or a MIDI track to record MIDI. With no track selected, Composer records audio onto a new track.
2. Click **Record** in the transport (or press `R`) to start from the current playhead. Transport starts if it is stopped.
3. Click **Record** or **Stop** again to finish the take. The clip is placed at the playhead start beat and can be undone with one step.
4. Microphone access is requested only when recording audio. Input monitoring stays off. Denying permission shows an explicit transport notice.

### Editor shortcuts

| Shortcut | Action |
| --- | --- |
| `Space` | Play or stop (stops recording if a take is in progress) |
| `R` | Start or stop recording |
| Trackpad / wheel | Scroll the arrangement |
| `Shift` + wheel | Scroll horizontally |
| Pinch or `Cmd/Ctrl` + wheel | Zoom time around the pointer |
| `Option/Alt` + wheel | Resize track or piano-roll rows |

### Track automation

1. Click **A** on a track header and choose **Show Volume** or **Show Pan**.
2. Use **Add point at playhead** or double-click the lane to author points (values snap to the current grid).
3. Drag points to edit; arrow keys nudge by snap (Shift ×4); Delete removes selected points.
4. Static volume/pan sliders remain the baseline before the first automation point. Lane bypass disables playback automation but keeps points editable.
5. Beat positions stay beat-relative when tempo changes. Each lane is capped at 512 points.

> Screenshots are not in the repo yet. When you have UI captures, put them in [`docs/assets/`](docs/assets/) as `arrangement.png`, `piano-roll.png`, and so on, then link them from this section.

## Quick start

Prerequisites: Node.js 20.19+ and npm.

```bash
npm install
npm run dev
```

`npm run dev` launches the Electron app through Nx and Electron Forge.

### OpenAI (Composer chat)

Composer chat streams through OpenAI from the Electron main process. Open **Composer → Settings…** (`Cmd/Ctrl+,`) to save an OpenAI API key in encrypted operating-system storage, optionally override the base URL or model, test the connection, or remove the saved key.

In development, `OPENAI_API_KEY` in `.env` (and optional `OPENAI_MODEL` / `OPENAI_BASE_URL`) is loaded into the process environment as a fallback. The renderer never receives the key.

Custom endpoints receive your API key. HTTPS is required for non-loopback hosts, including private corporate or self-hosted proxies. HTTP is allowed only for localhost loopback hosts. Metadata endpoints such as `169.254.169.254` are blocked.

Without an OpenAI key, Composer chat stays disabled with an inline Settings prompt. Legacy deterministic MIDI generators still run locally, and the optional OpenAI intent planner falls back to local keyword matching when credentials are unavailable.

### ElevenLabs Music (optional)

Open **Composer → Settings…** (`Cmd/Ctrl+,`) to save an ElevenLabs API key in encrypted operating-system storage, test Music API access, or remove the saved key. In development, `ELEVENLABS_API_KEY` in `.env` remains available as a fallback.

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
npm run test:coverage
npm run typecheck
npm run lint
npm run smoke
npm run build        # unsigned local .app
npm run package:mac  # unsigned DMG and ZIP
```

The Nx app lives in `apps/desktop`. See [`DESKTOP_SMOKE.md`](DESKTOP_SMOKE.md) for the manual parity and packaged-app checklist.

## Generative refinement loop

A tight demo path for the AI-native workflow:

1. Select bars 9–16 on the timeline (startBar 8, endBar 16).
2. Ask Composer to generate four-on-the-floor drums for that range.
3. Preview, then click **Apply** — the generated drum clip stays selected with the same bar range.
4. Say **make the hi-hats quieter** — `editNotes` targets the selected clip without re-explaining context.
5. Apply again and open the piano roll to inspect hat velocities (kicks unchanged).
6. Optional follow-up: transpose the bass in the same range with `editNotes`.

Each generate and edit step is a reversible preview cycle (Apply to keep, Reject to discard, Undo to step back).

Creating a DMG needs macOS build tools and Python 3.8+ for the optional `appdmg` dependency. If an older Python appears first on `PATH`:

```bash
PYTHON=/usr/bin/python3 npm install
```

## License

Proprietary. See [LICENSE](LICENSE). All rights reserved © newyorkcompute.
