# The audio engine

This page explains how Composer turns a song into sound. For the messages the engine understands, and how to build and test it, see the [engine package](../packages/engine/README.md). For the whole app, see [How Composer works](how-composer-works.md).

## Two engines

| | Native engine | Browser engine |
| --- | --- | --- |
| Runs | In a process of its own | In the app's window |
| Made with | C++ | Web Audio and Tone.js |
| Plays VST3 plugins | Yes | No, a built-in sound stands in |
| Used | On a Mac, unless it is turned off in Settings | Everywhere else, and when the native engine fails |

The rest of the app doesn't know which one plays. It only talks to `audioEngine` in [`audio-engine.ts`](../apps/desktop/src/renderer/lib/audio/audio-engine.ts), and [`SwitchingEngine`](../apps/desktop/src/renderer/lib/audio/switching-engine.ts) passes each call on to the right one.

The two should sound the same. Tests compare the native engine with recordings of the browser engine. A change to the sound of one therefore needs the same change in the other.

## From the song to the speakers

```mermaid
flowchart LR
  subgraph window["Window"]
    song["Song"] --> score["Score<br/>native-score.ts"]
    files["Audio files"] --> library["Decoded audio<br/>native-audio-library.ts"]
  end
  subgraph main["Main process"]
    service["native-engine-service.ts"]
  end
  subgraph engine["Engine process"]
    commands["Control thread<br/>checks and prepares"] --> render["Audio thread<br/>mixes"]
  end
  score --> service
  library --> service
  service --> commands
  render --> speakers["Speakers"]
  render -.->|"position, levels"| service
  service -.-> song
```

1. [`usePlayback`](../apps/desktop/src/renderer/hooks/usePlayback.ts) hands each new version of the song to the engine.
2. [`native-score.ts`](../apps/desktop/src/renderer/lib/audio/native-score.ts) turns it into a score. Beats become seconds, and clips become regions that name a piece of audio.
3. Stretching, pitch changes and reversing happen in the window, before the engine gets the audio. The engine keeps each piece for as long as the song needs it, so moving or trimming a clip doesn't send it again. Stretching it or changing its pitch does, because that makes new audio. Notes are different: the engine plays the instruments itself.
4. The main process passes the messages on to the engine, and sends back where the song is and how loud each channel is.

The whole score is sent again after each edit. That keeps the two sides from drifting apart, and is cheap because audio isn't part of it.

## Where the sound comes out

Settings has a list of outputs, and [`sound-output.ts`](../apps/desktop/src/renderer/lib/audio/sound-output.ts) tells both engines which one to use, since samples and count-in clicks always play through the browser. While the chosen output is unplugged, both use the computer's default. The browser hides the ids of devices, so the native engine finds the same one by its name. On a Mac, when the output is plugged back in, songs return to it, but Chromium can keep playing samples and clicks through the default.

## Hearing yourself

While you sing or play, [`useHearInput`](../apps/desktop/src/renderer/hooks/useHearInput.ts) can have the native engine play the microphone back through the track that a recording would go on. The browser's engine can't do this, because its sound would come too late.

The microphone has its own thread and its own clock, which never runs exactly as fast as that of the headphones. [`LiveInput`](../packages/engine/native/live-input.cpp) sits between the two. It keeps a few milliseconds of sound waiting, and plays it a tiny bit faster or slower so that it never runs out or piles up. Meanwhile the engine asks the output for shorter pieces of sound, which takes more work but less time. If a heavy song can't keep up, the pieces get longer again.

Devices that look ahead, and plugins that are late, delay what you hear of yourself too, since the whole mix waits for them. The recording is made in the window as always, without effects, and doesn't depend on any of this.

## Changing a song while it plays

The audio thread has to deliver sound every few milliseconds, or you hear a crackle. So Composer's own code in [`Engine::render`](../packages/engine/native/engine.cpp) never allocates memory, waits for a lock or reads a file there. Plugins run on the same thread, and Composer can't make them follow this rule.

The control thread does that work instead. It builds everything the new version of the song needs, then hands it over in one step. The audio thread fades quickly from the old version to the new one, so that an edit doesn't click. Most tracks that didn't change are shared between both versions, so they don't play twice during the fade. Tracks with plugin effects, automated devices or a device that listens to another track do, and so does every track after a change of tempo, length or loop.

## The way through the mix

```mermaid
flowchart LR
  clips["Clips or<br/>instrument"] --> devices["Track<br/>devices"] --> fader["Volume<br/>and pan"]
  fader --> group["Group<br/>devices, volume"]
  fader --> master
  fader -.->|sends| shared["Shared effects<br/>devices, volume"]
  group -.->|sends| shared
  group --> master["Master<br/>devices, volume"]
  shared --> master
  master --> limiter["Limiter"] --> out["Out"]
```

A track plays into its group if it has one, or else straight into the master. The limiter at the end keeps the mix from clipping.

Some devices need to look ahead, so their sound comes out late. Composer works out how late each channel is and holds the others back, so that everything arrives together. [`mix-timing.ts`](../packages/song/src/mix-timing.ts) does this for both engines.

## When the native engine fails

A plugin runs inside the engine process, so one that crashes takes the engine with it. The main process also ends an engine that stops answering.

The browser engine follows the song all along without loading its audio. After a short gap, it plays on from the same beat. Built-in instruments stand in for plugins, plugin effects are left out, and a notice says so. The native engine starts again in the meantime and plays from the next time you press Play. If it soon fails again, it stays off until you restart Composer or turn it on again in Settings.

## Exports

An export doesn't record playback. A second engine process renders the song as fast as it can, without a sound card. The chat also uses this to measure a mix before and after a change. See [`native-bounce.ts`](../apps/desktop/src/renderer/lib/audio/native-bounce.ts) and [`offline-engine.ts`](../apps/desktop/src/main/offline-engine.ts).

Where the native engine is off, the browser engine exports with [`render-offline.ts`](../apps/desktop/src/renderer/lib/audio/render-offline.ts).

## Where to look

| To change | Start in |
| --- | --- |
| What the engine can be told | [`packages/engine/src`](../packages/engine/src) and [`commands.cpp`](../packages/engine/native/commands.cpp) |
| Mixing and timing | [`engine.cpp`](../packages/engine/native/engine.cpp) |
| How a song becomes a score | [`native-score.ts`](../apps/desktop/src/renderer/lib/audio/native-score.ts) |
| The browser engine | [`playback-engine.ts`](../apps/desktop/src/renderer/lib/audio/playback-engine.ts) |
| Switching between them | [`switching-engine.ts`](../apps/desktop/src/renderer/lib/audio/switching-engine.ts) |
