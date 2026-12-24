<p align="center">
  <img src="docs/assets/social.png" alt="Composer, an AI-native desktop music workstation" width="100%" />
</p>

<p align="center">
  <strong>AI-native desktop music workstation</strong><br />
  Drag in loops, generate parts that fit, edit any section with AI, and mix it all on one timeline.
</p>

<p align="center">
  <a href="#quick-start"><img src="https://img.shields.io/badge/quick_start-npm_run_dev-0a0b0d?style=flat-square" alt="Quick start" /></a>
  <a href="#quick-start"><img src="https://img.shields.io/badge/node-%3E%3D22.22.1-0a0b0d?style=flat-square" alt="Node.js 22.22.1+" /></a>
</p>

---

## Why Composer

Most AI music tools are one-shot generators: you get a clip, and then you're stuck. Composer is a desktop DAW you can stay inside. Bring your own audio, ask for a part that fits it, change a few bars, and keep going.

- **Layers that fit:** select some bars, ask for "a warm bassline", and get it on its own track, in time (with Google Lyria)
- **Singing on your track:** ask for a voice over your own instrumental, with your lyrics or new ones, and read the words in the audio editor (with Google Lyria)
- **A second pair of ears:** ask what the chords are, or what a loop is missing, and Gemini listens to the bars you select
- **Takes:** say "try again" or "less busy" and the clip keeps every version. Switch between them while the song plays, at matched loudness
- **Edits that stay put:** regenerate only the bars you select and keep the rest of the clip
- **Loops that lock:** drop in a loop and it matches the project tempo
- **Playback that keeps going:** move, trim, and loop while the music plays
- **Your files:** projects are plain folders you can move and back up

## Features

| Area | What you get |
| --- | --- |
| Arrangement | Multitrack timeline for audio and MIDI, with cycle playback and undo |
| Loops | Browse local sample folders and drag them in. Loops up to 90 seconds with a clear tempo match the project BPM; switch a matched loop back with **Original speed** |
| AI audio | Generate songs and parts, add layers, edit selected bars, use a clip as a reference, and split stems. A single generated clip lands right on the timeline, with undo. Stems and combined results wait for **Apply** or **Reject** |
| AI MIDI | Ask chat for MIDI in any style, such as jazzy chords or a swing beat. The AI writes the notes, and you preview them before you apply them |
| Melodies | Hum, sing or play a melody, then right-click the clip and choose **Turn into notes**. A new track plays it, ready to edit. This happens on your computer and uploads nothing |
| Recording | Record from the playhead (`R`) onto the selected audio or MIDI track. A one-bar count-in plays first. With no track selected, audio goes to a new track. Choose the microphone in Settings |
| Mixing | Volume and pan automation, plus a row of effects on each track: EQ, compressor, reverb, delay, and filter. The EQ shows the live sound behind its curve |
| Piano roll | Note, velocity, and quantize editing |
| Export | WAV mix, stems, and MIDI |
| MCP server | Control the open project from other AI apps |

### Shortcuts

| Shortcut | Action |
| --- | --- |
| `Space` | Play or stop |
| `R` | Start or stop recording |
| `Cmd/Ctrl` + `E` | Split the selected clip at the playhead |
| `Cmd/Ctrl` + `D` | Duplicate the selected clip, or the selected notes in the piano roll |
| `Cmd/Ctrl` + `A` | Select every note in the piano roll |
| `←` / `→` | Move the selected notes by one grid step |
| `↑` / `↓` | Move the selected notes by a semitone, or by an octave with `Shift` |
| `M` / `S` | Mute or solo the selected track |
| `Shift` + wheel | Scroll horizontally |
| Pinch or `Cmd/Ctrl` + wheel | Zoom time around the pointer |
| `Option/Alt` + wheel | Resize rows |

## Quick start

You need Node.js 22.22.1+ and npm 10.9.4 or later, up to 11.x. npm refuses to install with other versions. `nvm use` picks Node 24, which CI uses.

```bash
npm install
npm run dev
```

Composer is dark by default. Choose light, or match your computer, under **Settings → Appearance**.

## AI setup

Open **Composer → Settings…** (`Cmd/Ctrl+,`) to add keys. They are encrypted with your operating system's storage, and saved keys are never sent back to the editor window. In development, you can copy `.env.example` to `.env` instead.

| Service | Used for | `.env` key |
| --- | --- | --- |
| Google Gemini | Gemini models in chat, listening to your audio, and Lyria music generation, all with one paid key | `GEMINI_API_KEY` |
| OpenAI | GPT models in chat | `OPENAI_API_KEY` |
| Anthropic | Claude models in chat | `ANTHROPIC_API_KEY` |
| ElevenLabs | Music generation. Needs a paid account | `ELEVENLABS_API_KEY` |

Pick the model under the chat box. It lists the models of each service that has a key, and you can switch in the middle of a conversation. Until you pick one, Composer uses GPT-6.2 Sol, Gemini 4 Neon or Claude Opus 5.6, the first of these that has a key. MCP clients and the composition plan editor need none of them.

Pick Lyria or ElevenLabs for music in Settings or in the chat panel. Until you pick one, Composer uses whichever has a key, and Lyria if both do.

| | Google Lyria | ElevenLabs |
| --- | --- | --- |
| Longest generation from a prompt | 5 minutes | 30 seconds |
| Add a layer that fits | Yes | No |
| Sing over your track | Yes | No |
| Edit selected bars | Yes | Yes |
| Use a clip as a reference | Yes | Yes |
| Split into stems | No | Yes |
| Composition plans, up to 10 minutes | No | Yes |
| Sound Profiles | No | Yes |

Chat asks before it uploads your audio. Listening always goes to Google Gemini, whichever services you pick for chat and music, and includes vocals. Gemini can mishear, and does not notice wrong notes or bad timing. Generating from a prompt also costs money, but starts without asking. Tracks named as vocals are left out of layer uploads, because Lyria rejects vocals.

### Custom OpenAI endpoints

You can set a different base URL and model in Settings. With a different base URL, the model picker lists only that model for OpenAI. The endpoint receives your API key, so it must use HTTPS unless it runs on localhost.

### MCP server

While Composer is open, other AI apps on your computer can control the project with the same tools as chat. Copy the client configuration from **Settings → Local MCP**, and copy it again if the port changes.

There is no password, so any program on your computer can connect, including to the paid tools.

## Projects

New projects are saved in `Composer` inside your Music folder. Change that under **Settings → Projects folder**, or use **File → Save As…** to put one project somewhere else. A project is a folder:

```text
My Song.composer-project/
├── project.composer
└── assets/
```

Imported, recorded, and generated audio is copied into `assets/`, so you can move the folder anywhere. Composer autosaves as you work and offers to recover the last session after a crash.

## Development

The app lives in `apps/desktop`.

```bash
npm test
npm run test:coverage   # what CI runs; fails if coverage drops
npm run typecheck
npm run lint
npm run knip            # unused files, dependencies and exports
npm run doctor:changed  # React Doctor, new issues only
npm run test:songs      # makes, exports and reopens songs in the real app
npm run audit:ui        # accessibility and Lighthouse scores for each screen
npm run smoke
npm run build           # unsigned local .app
npm run package:mac     # unsigned DMG and ZIP
```

[`DESKTOP_SMOKE.md`](DESKTOP_SMOKE.md) is the manual checklist for a release. [`AGENTS.md`](AGENTS.md) has the rules for AI coding agents.

Building a DMG needs macOS build tools and Python 3.8+. If an older Python comes first on `PATH`, run `PYTHON=/usr/bin/python3 npm install`.

## License

Proprietary. See [LICENSE](LICENSE). All rights reserved © newyorkcompute.
