<p align="center">
  <img src="docs/assets/social.png" alt="Composer, an AI-native desktop music workstation" width="100%" />
</p>

<p align="center">
  <strong>AI-native desktop music workstation</strong><br />
  Arrange MIDI and audio on a timeline, generate and edit with AI, mix, record, and save work in portable project folders.
</p>

<p align="center">
  <a href="#quick-start"><img src="https://img.shields.io/badge/quick_start-npm_run_dev-0a0b0d?style=flat-square" alt="Quick start" /></a>
  <a href="#quick-start"><img src="https://img.shields.io/badge/node-%3E%3D22.13-0a0b0d?style=flat-square" alt="Node.js 22.13+" /></a>
</p>

---

## Why Composer

A lot of AI music tools are one-shot generators: you get a clip, and then you're stuck. Composer is a desktop DAW you can stay inside. It has a timeline, piano roll, mixing, recording, local playback, and project files. MIDI generation comes back as notes. Audio generation comes back as clips you can inpaint, split into stems, or use as a reference.

- Deterministic previews: hear ideas before you commit them
- Editable MIDI: drums, bass, chords, and melodies come back as notes you can tweak
- Editable AI audio: inpaint a range, separate stems, or condition the next take on a selected clip
- Portable projects: `.composer-project` folders keep the document and assets together
- Offline-friendly: local MIDI generators and keyword intent matching when OpenAI is not configured

## Features

| Area | What you get |
| --- | --- |
| Arrangement | Multitrack timeline for MIDI and imported audio, kept in sync |
| Piano roll | Note-level editing with preview before apply |
| Recording | Audio or MIDI from the playhead into a new clip on the selected track |
| Track effects | Per-track EQ, compressor, and reverb inserts with bypass and reset |
| Track automation | Volume/pan lanes in the clip row: show lane, add at playhead, double-click to add, drag and keyboard nudge, undoable edits |
| Track header menu | Right-click a header to reassign the instrument, add or duplicate a track, rename, or delete |
| Loops | Browse local sample folders in the left Browser and drag them onto the arrangement |
| AI / local MIDI | Drums, bass, chords, and melodies locally; unified Composer chat and the optional OpenAI planner when configured |
| AI audio | Optional ElevenLabs Music: prompt or composition-plan generation, inpainting, stems, audio references, and sound profiles |
| Projects | Open, save, autosave, and recover portable `.composer-project` folders |
| Export | MIDI out, WAV bounce, stem bounce, and unsigned macOS `.app` / DMG / ZIP builds |

### Recording

1. Select an audio track to record audio, or a MIDI track to record MIDI. With no track selected, Composer records audio onto a new track.
2. Click **Record** in the transport (or press `R`) to start from the current playhead. Transport starts if it is stopped.
3. Click **Record** or **Stop** again to finish the take. The clip is placed at the playhead start beat and can be undone with one step.
4. Microphone access is requested only when recording audio. Input monitoring stays off. Denying permission shows an explicit transport notice.

### Track effects

Open **FX** on a track header to enable, bypass, or reset EQ, compressor, and reverb. Changes apply to live playback on slider release and are included in WAV bounce and stem export. Insert order is EQ → compressor → reverb.

### Track automation

1. Click **A** on a track header and choose **Show Volume** or **Show Pan**.
2. Use **Add point at playhead** or double-click the lane to author points (values snap to the current grid).
3. Drag points to edit; arrow keys nudge by snap (Shift ×4); Delete removes selected points.
4. Static volume/pan sliders remain the baseline before the first automation point. Lane bypass disables playback automation but keeps points editable.
5. Beat positions stay beat-relative when tempo changes. Each lane is capped at 512 points.

### Track header menu

Right-click a track header (or focus it and press Shift+F10) for track actions. New tracks are inserted under the one you clicked. Duplicate settings copies mix, inserts, and automation without clips. Duplicate settings and content also copies clips. Delete unused Tracks removes every track that has no clips. Mute and solo stay on the header buttons as well.

### Editor shortcuts

| Shortcut | Action |
| --- | --- |
| `Space` | Play or stop (stops recording if a take is in progress) |
| `R` | Start or stop recording |
| Trackpad / wheel | Scroll the arrangement |
| `Shift` + wheel | Scroll horizontally |
| Pinch or `Cmd/Ctrl` + wheel | Zoom time around the pointer |
| `Option/Alt` + wheel | Resize track or piano-roll rows |

> Screenshots are not in the repo yet. When you have UI captures, put them in [`docs/assets/`](docs/assets/) as `arrangement.png`, `piano-roll.png`, and so on, then link them from this section.

## Quick start

Prerequisites: Node.js 22.13+ and npm 10. `.nvmrc` pins Node 22; `nvm use` selects it. npm refuses other Node versions and npm 11 or newer.

```bash
npm install
npm run dev
```

`npm run dev` launches the Electron app through Nx and Electron Forge.

### OpenAI (Composer chat)

Composer chat streams through OpenAI from the Electron main process. Open **Composer → Settings…** (`Cmd/Ctrl+,`) to save an OpenAI API key in encrypted operating-system storage, optionally override the base URL or model, test the connection, or remove the saved key. Packaged builds use the same Settings flow.

In development, `OPENAI_API_KEY` in `.env` (and optional `OPENAI_MODEL` / `OPENAI_BASE_URL`) is loaded into the process environment as a fallback. The renderer never receives the key.

Custom endpoints receive your API key. HTTPS is required for non-loopback hosts, including private corporate or self-hosted proxies. HTTP is allowed only for localhost loopback hosts. Metadata endpoints such as `169.254.169.254` are blocked.

Without an OpenAI key, Composer chat stays disabled with an inline Settings prompt. Legacy deterministic MIDI generators still run locally, and the optional OpenAI intent planner falls back to local keyword matching when credentials are unavailable.

### ElevenLabs Music (optional)

Open **Composer → Settings…** (`Cmd/Ctrl+,`) to save an ElevenLabs API key in encrypted operating-system storage, test Music API access, or remove the saved key. In development, `ELEVENLABS_API_KEY` in `.env` remains available as a fallback. The renderer never receives the key.

With a key configured you can:

1. Ask Composer chat to generate music from a prompt, or draft a composition plan and edit chunks in the visual plan editor before generating.
2. Stop in-flight generation from chat; Composer cancels the paid Music request, not only the chat turn.
3. Select a range on an audio clip and inpaint it, split a clip into provider stems, or condition a new generation on a selected clip as an audio reference.
4. Manage **Sound Profiles** (Music Finetunes) in Settings and apply a completed profile to later generations.
5. Inspect local audio analysis on a clip, and optionally align generated audio to the beat grid.

Prompt generation is capped at 30 seconds with ElevenLabs and 5 minutes with Google Lyria. Composition plans can run up to 10 minutes across chunks. Paid operations (upload, inpaint, stems, references, finetune training) ask for confirmation first. Video-to-music is not implemented.

## Projects

A Composer project is a portable folder:

```text
My Song.composer-project/
├── project.composer
└── assets/
```

Imported and recorded audio is copied into `assets/`. The project document stores only validated relative paths.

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

Creating a DMG needs macOS build tools and Python 3.8+ for the optional `appdmg` dependency. If an older Python appears first on `PATH`:

```bash
PYTHON=/usr/bin/python3 npm install
```

## Generative refinement loop

A tight demo path for the AI-native MIDI workflow:

1. Select bars 9–16 on the timeline (startBar 8, endBar 16).
2. Ask Composer to generate four-on-the-floor drums for that range.
3. Preview, then click **Apply** — the generated drum clip stays selected with the same bar range. Apply/Reject also appear in the global preview banner.
4. Say **make the hi-hats quieter** — `editNotes` targets the selected clip without re-explaining context.
5. Apply again and open the piano roll to inspect hat velocities (kicks unchanged).
6. Optional follow-up: transpose the bass in the same range with `editNotes`.

MIDI edits, stem separation, and combined generations stay in preview until you choose Apply or Reject. A single generated audio clip lands directly on the timeline with the default alignment. Delete the clip or use Undo to reverse the whole generation, including any new track and plan sections. Undo also restores the original clip after inpainting.

## License

Proprietary. See [LICENSE](LICENSE). All rights reserved © newyorkcompute.
