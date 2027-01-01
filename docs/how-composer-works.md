# How Composer works

Composer is a music app for the desktop, built with Electron. This page shows its parts and how they fit together. Three more go into detail:

- [The audio engine](audio-engine.md): how a song becomes sound
- [Effects and plugins](plugins.md): the built-in effects, and VST3 plugins such as Serum
- [How the AI edits a song](ai-editing.md): from a chat message to a changed track

To run the code, see the [README](../README.md#run-it-from-the-code).

## The parts

```mermaid
flowchart TB
  subgraph computer["Your computer"]
    window["<b>Window</b><br/>editor, chat, the open song"]
    main["<b>Main process</b><br/>files, API keys, network"]
    engine["<b>Audio engine</b><br/>sound and VST3 plugins"]
    window <-->|IPC| main
    main <-->|pipes| engine
  end
  providers["AI providers"]
  server["Composer's server"]
  main <-->|with your own keys| providers
  main <-->|with credits| server
  server <--> providers
```

**The window** is a web page made with React. It holds the open song, draws it and changes it. The chat's tools run here too, because this is where the song is. The page can't open files or start programs by itself.

**The main process** does what the window can't: it reads and writes files, keeps API keys, talks to the internet and starts the audio engine. The window asks it through a fixed list of functions, `window.composer`, defined in [`preload.ts`](../apps/desktop/src/preload.ts) and [`shared/ipc.ts`](../apps/desktop/src/shared/ipc.ts).

**The audio engine** is a C++ program of its own, for the Mac. If it or a plugin crashes, the app stays open, and playback goes on in the window with the browser's audio. Other systems always play that way.

**Composer's server** is part of the [website](../apps/web/README.md). Only people who pay with credits need it. With your own API keys, the app talks to the AI providers directly. [Composer's AI services](ai-services.md) lists them and what they receive.

Each open song has its own window, chat and audio engine.

## The song is in the middle

A song is one plain object, a [`Project`](../packages/song/src/types.ts): tempo, key, sections, tracks, clips, notes, devices and curves. It names its audio files but doesn't contain them.

Every edit goes the same way, no matter who makes it:

```mermaid
flowchart LR
  hand["You, by hand"] --> action
  chat["The chat"] --> action
  other["Another AI app, over MCP"] --> action
  action["StoreAction"] --> reducer["projectReducer"]
  reducer --> song["New version<br/>of the song"]
  song --> screen["Screen"]
  song --> sound["Playback"]
  song --> file["Saved file"]
```

An edit never changes the song in place. [`projectReducer`](../packages/song/src/store.ts) takes the old version and a `StoreAction`, and returns a new version. The old one goes into the undo history, unless you only switched from one whole take of a clip to another. The screen, playback and saving then follow the new version, so none of them needs to know where an edit came from.

While the chat works, some of its edits are only a [preview](../packages/song/README.md#preview-a-change). You see and hear them, but they aren't saved and can't be undone until they become part of the song.

This is why you can undo what the chat did just like your own edits, and why the chat needs no way of its own into the editor.

The [song package](../packages/song/README.md) has the format and all editing rules. It knows nothing about React, Electron or sound. In the app, [`useProjectStore`](../apps/desktop/src/renderer/hooks/useProjectStore.tsx) holds the current version.

## What is saved

A song is a folder. `project.composer` has the song, `assets/` the audio files and `chat.json` the conversation. Edits to audio, such as trimming, stretching or a new pitch, are stored as settings of the clip. The recording itself stays as it was.

[`project-service.ts`](../apps/desktop/src/main/project-service.ts) reads and writes the folder.

## Where to look

| To change | Start in |
| --- | --- |
| What an edit does to the song | [`packages/song`](../packages/song/README.md) |
| The editor | [`renderer/components`](../apps/desktop/src/renderer/components) and [`renderer/hooks`](../apps/desktop/src/renderer/hooks) |
| Files, keys and the network | [`main`](../apps/desktop/src/main) |
| Playback and exports | [The audio engine](audio-engine.md) |
| Effects and plugins | [Effects and plugins](plugins.md) |
| What the chat can do | [How the AI edits a song](ai-editing.md) |
| Finding tempo, key, chords and notes in audio | [`packages/listen`](../packages/listen/README.md) |
| Requests to music models | [`packages/ai-music`](../packages/ai-music/README.md) |
| Knobs, menus and colors | [`packages/ui`](../packages/ui/README.md) |
| The website, accounts and credits | [`apps/web`](../apps/web/README.md) |

The `renderer` and `main` folders are in `apps/desktop/src`. Each app and package also has an `AGENTS.md` with its rules, such as what it may depend on.
