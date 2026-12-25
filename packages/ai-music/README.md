# @composer/ai-music

Makes music with AI services. So far it holds Google's Lyria: write a song or a part from a prompt, sing given lyrics, follow a piece of audio, change or extend a song, or add one new part to a mix. For ElevenLabs it only has the groundwork: sending a request with safe retries, reading its errors and the songs it streams, and its composition plans. It is not published yet.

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
- To change a song, use `replaceLyriaSection` or `extendLyriaSong` with its `metadata.providerSongId`. Lyria then continues its own version, which Google keeps for 55 days at most. For any other song, also pass `readAudio`, which uploads it. Lyria rejects uploads that contain vocals.
- `addLyriaPart` writes one part that fits a mix, such as a bassline, and returns it on its own. It takes two paid requests, or three after a copyright block.
- `followLyriaReference` writes a new track with the groove and sound of a recording.
- Use it on a server or in Electron's main process, where the API key stays secret. `errors` and `lyria-limits` also work in a browser.

`LyriaRequestError` explains why Google refused a request, `LyriaUploadNeededError` means a song can only be changed from its audio, `MusicNotConfiguredError` that there is no key, and `MusicCancelledError` that `signal` stopped it.

Tests pass their own `fetch`, so they never reach Google.
