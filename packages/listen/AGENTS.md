# Listening package

`packages/listen` finds the tempo, key, chords, notes, hits and loudness of audio. It follows the same rules as [the song package](../song/AGENTS.md), and may use `@composer/song`.

- Functions take samples and give back results. Decoding files, caching and starting workers belong to the app.
- In the app, import one file, as `@composer/listen/<file>`. The pitch model is large, and the index includes it.
- Keep the credits next to the pitch model and the chord weights, and in the About window. Their licenses require it.
