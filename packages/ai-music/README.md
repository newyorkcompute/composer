# @composer/ai-music

Makes music with AI services. So far it holds Google's Lyria: write a song or a part from a prompt, sing given lyrics, follow a piece of audio, or change a song it made before. It is not published yet.

```ts
import { generateLyriaMusic } from "@composer/ai-music";

const { audio, metadata } = await generateLyriaMusic(
  {
    requestId: crypto.randomUUID(),
    prompt: "Dusty boom-bap drums with a warm upright bass",
    musicLengthMs: 60_000,
    generationMode: "prompt",
  },
  { apiKey: process.env.GEMINI_API_KEY, signal },
);
```

- Every call costs money: Google charges for each request, however short the part.
- `audio` holds the bytes of a WAV or MP3 file, and `metadata.lyriaOutputFormat` says which. Lyria returns 45 seconds or more, so cut out a shorter part yourself.
- To change a song, pass its `metadata.providerSongId` as `previousInteractionId` and say in the prompt what should change.
- Use it on a server or in Electron's main process, where the API key stays secret. `errors` and `lyria-limits` also work in a browser.

`LyriaRequestError` explains why Google refused a request, `MusicNotConfiguredError` means there is no key, and `MusicCancelledError` that `signal` stopped it.

Tests pass their own `fetch`, so they never reach Google.
