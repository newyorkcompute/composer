# Composer's packages

The parts of Composer that other music apps can use, one at a time or together.

| Package | Gives you | Runs in | Needs |
| --- | --- | --- | --- |
| [`song`](song/README.md) | A song format, the rules for editing it, undo, and previews of a change | Anywhere | |
| [`listen`](listen/README.md) | The tempo, key, chords, notes, hits and loudness of recorded audio | Anywhere | `song` |
| [`ai-music`](ai-music/README.md) | Songs, parts, edits and stems from Google's Lyria and ElevenLabs, and songs from ACE Music and Mureka | Node, Electron's main process | `song`, API keys |
| [`ui`](ui/README.md) | A knob, a fader, level meters, a graph, buttons, form fields, menus and dialogs | React 19 | Tailwind 4, except for the first four |
| [`effects`](effects/README.md) | Audio effects, such as distortion, chorus and a limiter | Browsers, Node, C++ | |
| [`engine`](engine/README.md) | An audio engine in its own process, which can play VST3 instruments | macOS. Elsewhere without sound | `effects`, a C++20 compiler |

"Anywhere" is a browser, a web worker, Node or Electron.

[`assistant`](assistant/README.md), the instructions and tools of the chat, is only for Composer itself.

[`cloud`](cloud/README.md) connects the app to Composer's own server, for people who pay with credits.

[`database`](database/README.md) is only for Composer's own accounts, subscriptions and AI spending.

## Use them

They are not on npm yet, and their names and functions can still change. For now, work in a copy of this repository: run `npm install` at the top, add your app under `apps/`, and name the packages it uses in its `package.json`, as [`apps/desktop`](../apps/desktop/package.json) does.

They are written in TypeScript and are not compiled beforehand, so your app needs a bundler that reads TypeScript, such as Vite or esbuild.

Composer itself is the largest example. The timeline, the piano roll, the chat and playback in the browser are still part of the app, not packages.

## License

[MIT](../LICENSE). `listen`, `ui` and `engine` also contain work by others, whose credit has to stay. Their READMEs and the [third-party notices](../THIRD_PARTY_NOTICES.md) say which.
