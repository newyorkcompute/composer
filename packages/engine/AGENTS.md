# Engine package

`packages/engine` is a C++ audio engine that runs in a process of its own. Its README explains how it works and what it can play. It is on by default in the Mac app, and people can turn it off in Settings. While it is on, exports go through it too. The browser's engine takes over when it fails during playback. An export that fails only says so, because the browser can't play plugins.

- The interface reaches both engines only through `audioEngine` in `apps/desktop/src/renderer/lib/audio/audio-engine.ts`.
- `Engine::render` runs on the audio thread, so nothing it calls may allocate, free, lock or wait.
- Both engines have to sound the same. A change to how one plays clips, volume, pan or the limiter belongs in the other too.
- Set `COMPOSER_ENGINE_OUTPUT=muted` to run the app with the engine but without its sound.
