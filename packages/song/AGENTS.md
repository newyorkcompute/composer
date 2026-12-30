# Song package

`packages/song` holds the project file format, the `Project` type and the rules for editing a song. Import it as `@composer/song`, or one file as `@composer/song/<file>`.

- It has to run in a browser, in Node and beside a native audio engine, so it has no React, Tone, DOM, Node or Electron code, and `zod` is its only dependency. Its type check has no types for those, so using them fails.
- Pixels, pointers and CSS belong to the app. Split a function that mixes them with song rules.
- The app imports the package, never the other way around. Lint checks that.
- Never change a project, or any part of one, in place. Undo steps, drawing and playback share its parts and see a change only when an object is a new one. Make a new object for what changes and keep the others.
