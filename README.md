<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/banner-light.png" />
    <img src="docs/assets/banner-dark.png" alt="Composer, the AI-native DAW for Mac. Someone with a laptop at a sunlit wall, drawn in dots, with colored notes rising from it." width="838" />
  </picture>
</p>

<p align="center">
  <strong>Make anything you can hear.</strong><br />
  Drag in loops, generate parts that fit, edit any section with AI, and mix it all on one timeline.
</p>

<p align="center">
  <strong><a href="https://heycomposer.com">Get Composer for Mac</a></strong>
  · <a href="#install-on-a-mac">How to install</a>
  · <a href="https://github.com/newyorkcompute/composer/releases">All versions</a>
  · <a href="#run-it-from-the-code">Run it from the code</a>
</p>

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/screenshots/editor-light.png" />
  <img src="docs/assets/screenshots/editor-dark.png" alt="A song playing in Composer: samples on the left, vocal, drum, bass and keys tracks on the timeline, and the chat on the right" width="100%" />
</picture>

Most AI music tools make one clip, and then you're stuck with it. Composer is a desktop DAW you can stay in: bring your own audio, ask for a part that fits, change a few bars, and keep going.

## Install on a Mac

You need a Mac with an Apple chip (M1 or later) and macOS 13 or later.

1. Get the `.dmg` from [heycomposer.com](https://heycomposer.com) or the [latest release](https://github.com/newyorkcompute/composer/releases/latest).
2. Open the `.dmg`. In the window that appears, drag the Composer icon into **Applications**.
3. Open Composer from Applications. macOS blocks it the first time, because Apple hasn't checked it. Click **Done**, not **Move to Trash**.
4. Open **System Settings → Privacy & Security**, scroll down to **Security**, click **Open Anyway** next to the line about Composer, and enter your Mac's password.

You do this once. After that, Composer downloads new versions itself. Click **Update** at the top right to install one.

To use AI, sign in and use credits, or add [your own API keys](#use-your-own-api-keys). The editor works without either. To sign in, click **Continue with Google** on the welcome screen, or **Sign in** at the bottom left.

The first 100 people who sign in get [$20 of AI credits, free](https://heycomposer.com/pricing). After that, new accounts get a smaller amount. No card needed.

Composer is in early development. It also runs on Linux, but only from the code. Windows is untested.

## What you can do

### Make parts that fit

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/screenshots/vocals-light.png" />
  <img src="docs/assets/screenshots/vocals-dark.png" alt="An AI vocal in the audio editor, with its waveform and its lyrics" width="100%" />
</picture>

- **Add a layer:** select some bars, ask for "a warm bassline", and Google Lyria writes it to fit, on its own track.
- **Add a voice:** have your own instrumental sung over, with your lyrics or new ones. The words show in the audio editor.
- **Keep every take:** say "try again" or "less busy" and switch between versions while the song plays, at matched loudness.
- **Combine the best parts:** see the takes of a clip below each other, and click the best line of each.
- **Change only some bars:** regenerate the bars you select and leave the rest of the clip alone.
- **Ask what it hears:** Gemini listens to the bars you select and tells you the chords, or what is missing. Your ChatGPT plan can listen too.
- **Understand a sample:** Composer works out its tempo, key, chords, bass notes and drum pattern on your computer, for free. Correct what is wrong, and the chat writes parts that fit.
- **Say it instead:** press the microphone in the chat box, speak, and your words appear there to check and send. Needs an OpenAI or Gemini key, or your ChatGPT plan.
- **Arrange by asking:** "repeat the chorus", "cut the bridge" or "add 4 empty bars here" moves the music of every track.
- **Show it a picture:** paste, drop or pick sheet music, a chord chart, a plugin's settings or a cover, and say what to do with it.
- **Go back:** return the song to how it was before any of your last 50 chat requests.

### Work with your own audio

- **Loops lock to the tempo:** drop in a loop of up to 90 seconds with a clear beat and it follows the song. **Original speed** switches it back.
- **Change the tempo any time:** notes, recordings and generated songs all follow, and keep their pitch.
- **Change the key:** ask the chat for another key and the notes and audio move there. Drums stay as they are.
- **Find sounds on Splice:** search Splice in the panel on the left, or ask the chat, and drag a sound into the song. Searching is free. Downloads need a paid Splice plan.
- **Chop and change:** slice at the hits, reverse, change the pitch or volume, crossfade.
- **Join and bounce:** make one clip of several with **Join clips**, or turn a track with its instrument and effects into audio with **Bounce in Place**. The original track stays, muted.
- **Record:** the microphone or MIDI, after a one-bar count-in. With the cycle on, each pass becomes a take. Choose your microphone, and the headphones or speakers you listen on, in **Settings > Audio**.
- **Hear yourself:** put on headphones and press the headphones button in the top bar. You hear your voice or guitar through the effects of the selected audio track, before and while you record. The recording itself stays without effects.
- **Hum a part:** press **+** in the chat, choose **Hum or sing**, and say what to do with it, such as "play this on piano and add drums". You can also paste or drop an audio file into the chat. Or right-click a recorded melody and choose **Turn into notes**. Finding the notes happens on your computer and uploads nothing.
- **Write MIDI:** in the piano roll, on a MIDI keyboard, with your computer's keys, or by asking the chat.
- **Make a beat:** open a drum clip and click boxes on the step sequencer. Drag across to draw, or up and down to set how loud a hit is. Start from a ready-made beat, add swing, or switch to **Notes** for the piano roll. Press Command-K for drum pads that you play with the mouse or your computer keyboard, and record to put what you play on the steps.
- **Arpeggiate and strum:** select chords in the piano roll, click **Arpeggiate** or **Strum**, and change the settings while the song plays. The chat can do it too.

### Mix

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/screenshots/devices-light.png" />
  <img src="docs/assets/screenshots/devices-dark.png" alt="The effects on a vocal: an EQ with the live sound behind its curve, a compressor and a delay" width="100%" />
</picture>

- **Effects:** EQ, compressor, limiter, gate, de-esser, reverb, delay, filter, distortion, saturator, bitcrusher, chorus, flanger, phaser, tremolo and a utility for gain and stereo width, on tracks, groups or the whole mix. A compressor can duck one track under another, such as a bass under the kick.
- **Groups and shared effects:** put the drums under one fader, or several tracks in the same reverb.
- **Your own plugins:** play VST3 instruments such as Serum and use VST3 effects, if they are made for Apple silicon.
- **Automation:** draw changes to a track's volume, pan and most effect settings.
- **Mix by asking:** the chat can set levels, clip fades, effects, groups and shared effects, and draw automation such as a filter sweep. You can undo each step.
- **Export:** the song, or only some of its bars, as WAV, MP3, M4A or FLAC, its stems as WAV, and MIDI.

The keyboard shortcuts are listed in the app, under **Help → Keyboard Shortcuts** (`Cmd/Ctrl+/`). To tell us about a problem or an idea, use **Help → Send Feedback…** or the megaphone at the bottom left.

## Use your ChatGPT plan

With a paid ChatGPT plan and [Codex](https://developers.openai.com/codex) on your computer, you need no key. Press **Connect** under **Settings → API keys** (`Cmd/Ctrl+,`), and chat, instrumental parts, sound effects, spoken voices, listening and dictation run on your plan. [How it works](docs/ai-services.md#chatgpt-plan).

## Use your own API keys

Open **Settings → API keys** and add at least one:

| Service | Used for |
| --- | --- |
| Google Gemini | Gemini in chat, listening to your audio, and music from Lyria. One paid key covers all three |
| OpenAI | GPT in chat |
| Anthropic | Claude in chat |
| ElevenLabs | Music, and stems for guitar and piano. Needs a paid account |
| ACE Music | Whole songs. Needs prepaid API credit |
| Mureka | Whole songs, and parts that fit your song. Needs prepaid API credit |

A Gemini key is the best one to start with. [AI services](docs/ai-services.md) explains what each can do, what gets uploaded, what costs money, and how to control Composer from other AI apps.

## Your files

New projects are saved in `Composer` inside your Music folder. Change that under **Settings → General**, or use **File → Save As…** to put one project somewhere else. A project is a folder:

```text
My Song.composer-project/
├── project.composer
└── assets/
```

Audio you import, record or generate is copied into `assets/`, so you can move or back up the folder as it is.

To have two projects open at once, choose **File → New Window** and open the other one there.

Composer saves your changes into the project as you work, so you don't have to save before you close it. To take changes back, use Undo or **File → Go Back to Version**. **Restore a track**, under a reply in the chat, takes back what that reply did to one track. A project keeps its last 10 versions: the song as it was when you opened it, and one for every time you choose Save. Until you first save a new song, Composer keeps a recovery copy of it and offers that after a crash.

## Development

### Run it from the code

You need Node.js 22.22.1+ and npm 10.9.4 or later, up to 11.x. npm refuses to install with other versions. `nvm use` picks Node 24, which CI uses.

```bash
git clone https://github.com/newyorkcompute/composer.git
cd composer
npm install
npm run dev
```

### Find your way around

**[How Composer works](docs/how-composer-works.md)** shows the parts and how they fit together. Three more guides go into detail: [the audio engine](docs/audio-engine.md), [effects and plugins](docs/plugins.md) such as Serum, and [how the AI edits a song](docs/ai-editing.md).

| Folder | What it holds |
| --- | --- |
| [`apps/desktop`](apps/desktop) | The app |
| [`apps/web`](apps/web/README.md) | The website, accounts and the AI service |
| [`packages/song`](packages/song/README.md) | The song format and its editing rules |
| [`packages/listen`](packages/listen/README.md) | Finding tempo, key, chords and notes in audio |
| [`packages/ai-music`](packages/ai-music/README.md) | Requests to Lyria, ElevenLabs, ACE Music and Mureka |
| [`packages/ui`](packages/ui/README.md) | Knobs, faders, buttons, menus, dialogs and colors |
| [`packages/effects`](packages/effects/README.md) | The sound of the effects |
| [`packages/engine`](packages/engine/README.md) | The native audio engine, which the Mac app uses |

The packages are meant to be used in other music apps too, but are not on npm yet. [Start here](packages/README.md) to pick one.

```bash
npm test
npm run test:coverage   # fails if coverage drops
npm run typecheck
npm run lint
npm run knip            # unused files, dependencies and exports
npm run doctor:changed  # React Doctor, new issues only
npm run test:songs      # makes, exports and reopens songs in the real app
npm run audit:ui        # accessibility and Lighthouse scores for each screen
npm run build           # unsigned local Composer Dev.app
npm run package:mac     # unsigned DMG and ZIP. docs/releasing.md explains real releases
```

The app that `npm run dev` or `npm run build` makes has an amber icon and is called Composer Dev. The one from `npm run package:mac` is the black Composer that people download. Each has its own settings, API keys and copies for after a crash, and both save songs in `Music/Composer`.

The [release checklist](docs/release-checklist.md) lists what to check by hand. [`AGENTS.md`](AGENTS.md) has the rules for AI coding agents, and each app and package adds its own.

Found a bug or have an idea? Read [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, see [SECURITY.md](SECURITY.md).

Building a DMG needs macOS build tools and Python 3.8+. If an older Python comes first on `PATH`, run `PYTHON=/usr/bin/python3 npm install`.

## Contributors

<a href="https://github.com/newyorkcompute/composer/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=newyorkcompute/composer" alt="Profile pictures of the people who have contributed to Composer" />
</a>

Want to be here? Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) © newyorkcompute. Recordings, models and code from other projects keep their own licenses, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
