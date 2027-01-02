# @composer/engine

An audio engine in C++ that plays a song in a process of its own. A busy window can't make it
stutter, and it can host plugins, which a browser can't. It is not published yet. Composer's
Mac app uses it unless someone turns it off in Settings.

It plays audio clips with their cuts, fades and gain, track and group volume, pan, sends to shared
effects, the cycle, the metronome with a count-in, and the limiter at the end. It plays notes
through VST3 instruments, a synth, and a sampler. The app hands over the synth's patches and the
sampler's recordings, which make up Composer's own instruments and play the user's own samples. It
runs Composer's own devices and VST3 effects, and lets the other channels wait for the ones that
sound late. Volume,
pan and knobs can move along curves. It can also play back a microphone through a track. It uses no
libraries, only the computer's own audio input and output. So far that is macOS.
Elsewhere it runs without sound, which is enough for the tests.

## Try it

This plays one note on a synth and gives you the samples, as fast as the computer can. It runs in
Node and needs a C++20 compiler, which on a Mac comes with Xcode's command line tools:

```ts
import { spawn } from "node:child_process";
import { EngineCommands, OfflineReplyReader, type EngineScore } from "@composer/engine";
import { buildEngine } from "@composer/engine/build";

const CLICK = 1;
const SYNTH = 1;
const score: EngineScore = {
  revision: 1,
  secondsPerBeat: 0.5,
  endSeconds: 2,
  cycle: null,
  masterGain: 1,
  masterDevices: [],
  latencySeconds: 0,
  groups: [],
  effects: [],
  tracks: [
    { gain: 0.8, pan: 0, group: null, instrumentId: SYNTH, devices: [], holdBackSeconds: 0, sends: [] },
  ],
  regions: [],
  notes: [{ track: 0, startSeconds: 0, durationSeconds: 1, pitch: 60, velocity: 0.8 }],
  isMetronomeOn: false,
  clicks: [],
  pulseAudioId: CLICK,
  accentAudioId: CLICK,
};

const engine = spawn(await buildEngine(), ["--offline"], { stdio: ["pipe", "pipe", "inherit"] });
const commands = new EngineCommands(48_000);
for (const message of [
  commands.configure(),
  // Every score names a sound for the metronome, also when it is off.
  ...commands.addAudio(CLICK, { sides: [new Float32Array(480)] }),
  commands.addSynth(SYNTH, {
    level: 0.5,
    oscillators: [{ wave: "sawtooth", level: 1 }],
    envelope: { attack: 0.01, decay: 0.2, sustain: 0.6, release: 0.3 },
  }),
  commands.setScore(score),
  commands.startOffline(),
  commands.render(2),
]) {
  engine.stdin.write(message);
}
engine.stdin.end();

const reader = new OfflineReplyReader();
for await (const bytes of engine.stdout) {
  for (const { samples } of reader.read(bytes)) {
    if (samples.length > 0) console.log(samples.length / 2, "samples for each side");
  }
}
```

To hear a song instead, start it without `--offline`, on a Mac, and send `play` in place of
`startOffline` and `render`. Composer builds its scores from a song in
[`native-score.ts`](../../apps/desktop/src/renderer/lib/audio/native-score.ts).

## How it works

The app starts `composer-engine` and writes messages to its standard input. `EngineCommands` makes
them:

1. `configure` sets the sample rate, once.
2. `addAudio` hands over decoded audio. The app has already stretched, pitched or reversed it.
3. `setScore` sends the whole song: what plays when, and the mix. Send it again after each change,
   also while it plays. The engine crossfades to the new version on the same beat.
4. `play` and `stop`.
5. `addPlugin` loads a VST3 instrument, for tracks to name in the score, or an effect, for the
   score to name among the devices of any channel. `openPlugin` shows its window. When someone changes its sound, the engine reports the plugin's settings, and where the knobs they turned are now. Hand them to
   `addPlugin` the next time, and it sounds the same. It also reports how late the plugin sounds, if
   it does. Let the other tracks wait that long in the next score, with `holdBackSeconds`. An effect also reports how
   long it rings on, and whether it can listen to another track. Name that track as its `sidechain`
   in the score, as you do for a `ducker`, a compressor of Composer's own. The track is heard before its fader, so also while it is muted, and `aheadSeconds` says how
   long it has to wait for the device's own sound, or below zero how long that waits for it.
6. `addSynth` and `addSampler` make instruments that tracks can name too. `addSample` gives a
   sampler a recording for one pitch, also while it plays. Several for the same pitch and touch take
   turns, and notes of one `chokeGroup` cut each other off.
7. `noteOn` and `noteOff` play such an instrument by hand, whether or not the song plays. `stop`
   lets go of the keys too.
8. `listSettings` has the engine report a plugin's knobs, switches and menus, and `readSettings` how
   it shows them at other values. `changeSetting` turns one. `savePlugin` reports the state that
   `addPlugin` takes, with the change in it once the plugin has made some sound.
   The score can also move a plugin's knobs along curves, as `knobs` of an effect or `instrumentKnobs`
   of a track, by the ids that `listSettings` reports. While a curve moves one, the plugin gets its
   sound in blocks of at most 128 frames.
9. `readSpectrum` has the next status tell how loud each frequency is in the sound that leaves an EQ.
10. `setOutput` plays through another output device, by the name that Chromium shows for it. While
    no device has that name, and until this is sent, the computer's default output plays.
11. `setInput` plays back a microphone as soon as it picks something up, through the track that the
    score names as its `inputTrack`, or else straight in the mix. Each status says whether it is
    heard. If it is the computer's own, and so are the speakers, it isn't, as it would howl.

About 60 times a second the engine writes a line of JSON with the position and the levels, which
`engineReportSchema` reads, as it does what the engine has to say about plugins. It ends when its input does.

`composer-engine --output=muted` plays to the output device in silence, `--output=clock` keeps time
without a device, and hears a steady tone as its microphone. After 30 seconds without a message, a
sound, a microphone or an open plugin window, the engine
stops the output until the next message, because a running one keeps the computer awake.
`--rest-after=SECONDS` changes that time.

`composer-engine --offline` renders as fast as it can, for exports. It answers each message with a
line of JSON, and then with the samples if the message was `render`. `OfflineReplyReader` reads
that. `startOffline` starts the song so that the next `render` begins with its first beat, and
leaves out the limiter.

`composer-engine --list-plugins FILE` prints which instruments and effects are in a VST3 file, as
JSON that `pluginListSchema` reads. Some files hold several, which `addPlugin` tells apart by their
`classId`. On a Mac it ends with `WRONG_PROCESSOR_EXIT_CODE` if the plugin has no version for the
Mac's processor.

## Credits

The compressor and the waves of the synth follow Chromium's. Anything that ships this package has to
show [its license](../../THIRD_PARTY_NOTICES.md#chromium).

## Working on it

- `node packages/engine/scripts/build.mjs` compiles it, with any C++20 compiler. Starting,
  packaging and testing do that for you.
- `npx nx run engine:test` checks the samples it makes.
- `native/setting.cpp` says where a volume, a pan or a knob is at each frame of the song.
- `native/devices.cpp` runs Composer's own devices. Each version of the song starts with a copy of
  their memory, so an edit doesn't cut off an echo. `effect.cpp` takes its sound straight from
  `packages/effects/src/effects.cpp`, and `recipe-sound.cpp` plays effects made of small blocks with
  the `recipe.cpp` next to it. The EQ and the filter (`biquads.cpp`), the delay, the
  compressor and the reverb are written here, to sound as the browser's do. The compressor follows
  Chromium's, so keep its credit there and in the app's About window. `src/browser-devices.json` is
  a recording of those, which the tests compare with.
  `apps/desktop/scripts/record-devices/record.mjs` makes it.
- `native/voices.h` plays notes with a voice each, for the synth (`synth.cpp`) and the sampler
  (`sampler.cpp`), with the rules of `note-player.ts` and `note-voices.ts` in the app. The waves of
  the synth (`waves.cpp`) follow Chromium's, with the same credit as the compressor.
  `src/browser-instruments.json` is a recording of the app's synths, made by the same script.
- `native/vst3-plugin.cpp` hosts plugins. `native/vst3.h` declares the part of the VST3 interface
  that it needs, so there is no SDK to install. Plugins work on macOS, and well enough on Linux to
  test them, but without their windows. A plugin that delays its sound is heard late, and one that
  crashes takes the engine with it.
- `native/engine.cpp` has the mixer. `render` runs on the audio thread, so it may not allocate,
  free, lock or wait. Each change arrives there as a finished plan, and goes back to be freed.
  For a moment, the plan before it plays too, to fade out. The two share the tracks that sound the
  same in both up to their faders, because playing all of them twice takes too long in a big song.
