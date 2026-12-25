# @composer/ai-music

Makes music with Google's Lyria and with ElevenLabs: write a song or a part from a prompt, sing given lyrics, follow a piece of audio, and change or extend a song. Lyria can also add one new part to a mix, and ElevenLabs can compose from a plan with sections and split a recording into stems. It is not published yet.

## Lyria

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

## ElevenLabs

```ts
import { generateElevenLabsMusic } from "@composer/ai-music";

const { audio, metadata } = await generateElevenLabsMusic(
  { requestId: crypto.randomUUID(), prompt: "Warm lo-fi beat", musicLengthMs: 30_000 },
  { apiKey: process.env.ELEVENLABS_API_KEY, signal, onProgress: (phase) => console.log(phase) },
);
```

- `audio` holds an MP3. Making music and uploading a song cost money. A paid request is only repeated after a rate limit, because any other failure may have been charged.
- Songs are instrumental unless you pass `lyrics` or set `forceInstrumental: false`. The same goes for `generateLyriaMusic`.
- Pass a `compositionPlan` instead of a prompt to set each section's words, length and styles. `draftElevenLabsPlan` writes a plan from a prompt.
- To change a song, use `replaceElevenLabsSection` or `extendElevenLabsSong` with its `metadata.providerSongId`. For any other song, get an ID from `uploadElevenLabsSong` first. ElevenLabs may reject an upload for copyright. The parts it keeps can come back slightly different, so cut the new part out and place it in the original.
- `followElevenLabsReference` writes new music that follows up to 30 seconds of a song.
- `splitElevenLabsStems` splits a recording into vocals and the rest, or into up to six instruments. It checks the ZIP it gets back, but not that each stem is the audio its name says. ElevenLabs' MP3s don't mark the 25 ms of silence at their start, so this marks it in each stem, and players then start the stem together with the recording.
- `finetune` uses a sound that you trained at ElevenLabs.

`MusicGenerationError` explains what went wrong, with a corrected prompt or plan when ElevenLabs suggests one.

## Tests

Tests pass their own `fetch`, so they never reach a paid service.
