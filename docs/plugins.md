# Effects and plugins

This page explains how Composer's own effects work, and how it runs plugins by others, such as Serum. For the path that sound takes, see [The audio engine](audio-engine.md).

## Devices

The code calls every effect in the mix a device, or an insert. Tracks, groups, shared effects and the master each have a list of them, and sound passes through the list in order. A device is either one of Composer's own or a VST3 plugin.

[`track-inserts.ts`](../packages/song/src/track-inserts.ts) lists Composer's own, with the range, unit and default of each setting. The knobs, the automation curves and the chat all read that list, so they agree on what a device can do.

## Composer's own effects

There are two kinds, and it matters which one you change:

| | Effects | How they sound the same in both engines |
| --- | --- | --- |
| Written once | Distortion, saturator, bitcrusher, chorus, flanger, phaser, tremolo, limiter, gate, utility, de-esser, and the compressor while it listens to another track | One [C++ file](../packages/effects/src/effects.cpp). The native engine compiles it in, and the browser runs it as WebAssembly |
| Written twice | EQ, filter, delay, reverb, and the compressor otherwise | [`insert-nodes.ts`](../apps/desktop/src/renderer/lib/audio/insert-nodes.ts) builds them from Web Audio and Tone.js. The [native engine](../packages/engine/native) has versions that match them |

A new effect belongs in the first kind. [The effects package](../packages/effects/README.md#working-on-it) has the steps. Its controls go in [`components/editor/devices`](../apps/desktop/src/renderer/components/editor/devices).

## VST3 plugins

Composer runs VST3 instruments and effects on a Mac, in the native engine. A plugin needs a version for the Mac's processor. Other formats, such as Audio Units and VST2, don't work.

A plugin is someone else's program. Composer knows only what the VST3 standard lets it ask: play these notes, process this sound, list your settings, open your window, save your state.

```mermaid
flowchart LR
  subgraph app["Composer"]
    song["Song<br/>plugin name and state"]
    rack["native-instrument-rack.ts"]
  end
  subgraph engine["Engine process"]
    host["vst3-plugin.cpp"] <--> plugin["The plugin<br/>and its window"]
  end
  song --> rack -->|"load, notes, curves"| host
  host -->|"new state, turned knobs"| song
```

### Finding them

[`find-plugins.ts`](../apps/desktop/src/main/find-plugins.ts) looks through the Mac's two VST3 folders, the shared one and the user's own. It opens each file in a process of its own, so a plugin that crashes is only left out of the list. This happens once each time Composer starts, so a newly installed plugin shows up after a restart.

### In the song

An instrument plugin belongs to a MIDI track, and an effect plugin is a device. In both cases the song stores:

- **The plugin's name.** Another computer finds its own copy by it. The plugin itself is not in the song.
- **Its state.** This is everything set in the plugin, as data that only the plugin can read.
- **Chosen knobs.** These are the settings that automation curves can move.

If the plugin isn't there, a built-in instrument plays the notes, or the effect is left out. The name and state stay in the song, so it sounds right again once the plugin is back.

### Turning a knob

The plugin's window is its own, opened by the engine. When you change something in it:

1. The engine waits until the plugin has been left alone for a moment.
2. It sends the plugin's new state to the app, with the knobs that moved.
3. [`useTrackPlugins.ts`](../apps/desktop/src/renderer/hooks/useTrackPlugins.ts) stores them in the song, as an edit like any other.

So a turned knob can be undone. Undo gives the plugin its earlier state back.

### How the chat changes a plugin

The chat model can't see the plugin's window or read its state. It works with the plugin's list of settings, as the text the plugin shows for each, such as "300 Hz".

[`plugin-workbench.ts`](../apps/desktop/src/renderer/lib/audio/plugin-workbench.ts) opens a copy of the plugin in a separate engine process, so the one you hear isn't disturbed. There it changes the settings, plays a test sound before and after, and measures the difference. The new state then goes into the song as one edit, unless you changed the plugin in the meantime. The measurement goes back to the model, so it can tell whether the change did anything.

### Serum and other special cases

Serum loads and plays like any other plugin. One thing is extra: Composer can read its `.fxp` preset files, which otherwise only open in Serum's own window. The chat can then search the presets that are installed and pick one. See [`serum-presets.ts`](../apps/desktop/src/main/serum-presets.ts).

Kickstart also has a little code of its own, for its [trigger](../apps/desktop/src/renderer/lib/audio/kickstart-trigger.ts). No other plugin does. If one misbehaves, first look for a gap in how [`vst3-plugin.cpp`](../packages/engine/native/vst3-plugin.cpp) follows the standard, since a fix there helps every plugin.

### When a plugin crashes

It takes the engine process with it, but not the app or the song. During playback, the browser engine [takes over](audio-engine.md#when-the-native-engine-fails). Exports and the chat's plugin changes run in engine processes of their own. If a plugin crashes there, only that export or change fails.
