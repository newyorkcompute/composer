# @composer/engine

An audio engine in C++ that plays a song in a process of its own. A busy window can't make it
stutter, and later it can host plugins that a browser can't.

It plays audio clips with their cuts, fades and gain, track and group volume, pan, the cycle, the
metronome with a count-in, and the limiter at the end. It doesn't play notes, devices, shared
effects or automation yet. It uses no libraries, only the computer's own audio output. So far that
is macOS. Elsewhere it runs without sound, which is enough for the tests.

## How it works

The app starts `composer-engine` and writes messages to its standard input. `EngineCommands` makes
them:

1. `configure` sets the sample rate, once.
2. `addAudio` hands over decoded audio. The app has already stretched, pitched or reversed it.
3. `setScore` sends the whole song: what plays when, and the mix. Send it again after each change,
   also while it plays. The engine crossfades to the new version on the same beat.
4. `play` and `stop`.

About 60 times a second the engine writes a line of JSON with the position and the levels, which
`engineStatusSchema` reads. It ends when its input does.

`composer-engine --output=muted` plays to the output device in silence, `--output=clock` keeps time
without a device, and `--offline` writes the samples to standard output when it gets `render`.

## Working on it

- `node packages/engine/scripts/build.mjs` compiles it, with any C++20 compiler. Starting,
  packaging and testing do that for you.
- `npx nx run engine:test` checks the samples it makes.
- `native/engine.cpp` has the mixer. `render` runs on the audio thread, so it may not allocate,
  free, lock or wait. Each change arrives there as a finished plan, and goes back to be freed.
