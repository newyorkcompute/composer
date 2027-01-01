# @composer/ai-music

Makes music with Google's Lyria, ElevenLabs, ACE Music and Mureka: write a song or a part from a prompt, sing given lyrics, follow a piece of audio, and change or extend a song. ACE Music only writes whole songs. Lyria and Mureka can also add one new part to a mix, and ElevenLabs can compose from a plan with sections and split a recording into stems. It is not published yet.

## Which one to use

| | Lyria | ElevenLabs | ACE Music | Mureka |
| --- | --- | --- | --- | --- |
| Write a song, with or without lyrics | `generateLyriaMusic` | `generateElevenLabsMusic` | `generateAceMusic` | `generateMurekaMusic` |
| Replace a section | `replaceLyriaSection` | `replaceElevenLabsSection` | | |
| Make a song longer | `extendLyriaSong` | `extendElevenLabsSong` | | |
| Follow a recording | `followLyriaReference` | `followElevenLabsReference` | | |
| Add one part to a mix | `addLyriaPart` | | | `addMurekaPart` |
| Plan the sections first | | `draftElevenLabsPlan` | | |
| Split into stems | | `splitElevenLabsStems` | | |

You need a key from [Google AI Studio](https://aistudio.google.com/apikey), [ElevenLabs](https://elevenlabs.io/app/settings/api-keys) [ACE Music](https://acemusic.ai/developer/keys/) or [Mureka](https://platform.mureka.ai), and pay them for what you make. The keys belong on a server or in Electron's main process, never in a web page.

`requestId` is any text of your own. It comes back in `metadata.clientRequestId`. `signal` is an `AbortSignal` that stops the request, and you can leave it out.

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

To change eight seconds of that song:

```ts
import { replaceLyriaSection } from "@composer/ai-music";

const edited = await replaceLyriaSection(
  {
    requestId: crypto.randomUUID(),
    song: { songId: metadata.providerSongId },
    musicLengthMs: 60_000,
    rangeMs: { startMs: 16_000, endMs: 24_000 },
    prompt: "A drum break with no bass",
  },
  { apiKey: process.env.GEMINI_API_KEY },
);
```

You get the whole song back, and the rest of it can change a little. Cut the new part out and place it in the original.

- Every call costs money: Google charges for each request, however short the part.
- `audio` holds the bytes of a WAV or MP3 file, and `metadata.lyriaOutputFormat` says which. Lyria returns 45 seconds or more, so cut out a shorter part yourself.
- To change a song, use `replaceLyriaSection` or `extendLyriaSong` with its `metadata.providerSongId`. Lyria then continues its own version, which Google keeps for 55 days at most. For any other song, also pass `readAudio`, which uploads it. Lyria rejects uploads that contain vocals.
- `addLyriaPart` writes one part that fits a mix, such as a bassline, and returns it on its own. It takes two paid requests.
- After a block by Google's copyright filter, every Lyria function asks once more in other words. Google does not bill the blocked request.
- `followLyriaReference` writes a new track with the groove and sound of a recording.
- `errors` and `lyria-limits` also work in a browser.

`LyriaRequestError` explains why Google refused a request, `LyriaUploadNeededError` means a song can only be changed from its audio, `MusicNotConfiguredError` that there is no key, and `MusicCancelledError` that `signal` stopped it.

## ElevenLabs

```ts
import { generateElevenLabsMusic } from "@composer/ai-music";

const { audio, metadata } = await generateElevenLabsMusic(
  { requestId: crypto.randomUUID(), prompt: "Warm lo-fi beat", musicLengthMs: 30_000 },
  { apiKey: process.env.ELEVENLABS_API_KEY, signal, onProgress: (phase) => console.log(phase) },
);
```

To split a recording into vocals and the rest:

```ts
import { readFile, writeFile } from "node:fs/promises";
import { splitElevenLabsStems } from "@composer/ai-music";

const { stems } = await splitElevenLabsStems(
  {
    requestId: crypto.randomUUID(),
    bytes: await readFile("song.mp3"),
    mimeType: "audio/mpeg",
    filename: "song.mp3",
    vocalsOnly: true,
  },
  { apiKey: process.env.ELEVENLABS_API_KEY },
);
for (const { label, bytes } of stems) await writeFile(`${label}.mp3`, bytes);
```

- `audio` holds an MP3. Making music and uploading a song cost money. A paid request is only repeated after a rate limit, because any other failure may have been charged.
- Songs are instrumental unless you pass `lyrics` or set `forceInstrumental: false`. The same goes for `generateLyriaMusic`.
- Pass a `compositionPlan` instead of a prompt to set each section's words, length and styles. `draftElevenLabsPlan` writes a plan from a prompt.
- To change a song, use `replaceElevenLabsSection` or `extendElevenLabsSong` with its `metadata.providerSongId`. For any other song, get an ID from `uploadElevenLabsSong` first. ElevenLabs may reject an upload for copyright. The parts it keeps can come back slightly different, so cut the new part out and place it in the original.
- `followElevenLabsReference` writes new music that follows up to 30 seconds of a song.
- `splitElevenLabsStems` splits a recording into vocals and the rest, or into up to six instruments. It checks the ZIP it gets back, but not that each stem is the audio its name says. ElevenLabs' MP3s don't mark the 25 ms of silence at their start, so this marks it in each stem, and players then start the stem together with the recording.
- `finetune` uses a sound that you trained at ElevenLabs.

`MusicGenerationError` explains what went wrong, with a corrected prompt or plan when ElevenLabs suggests one.

## ACE Music

```ts
import { generateAceMusic } from "@composer/ai-music";

const { audio, metadata } = await generateAceMusic(
  {
    requestId: crypto.randomUUID(),
    prompt: "90s R&B, warm Rhodes, a smooth female lead",
    lyrics: "[Verse]\nCity lights are low",
    musicLengthMs: 120_000,
  },
  { apiKey: process.env.ACE_MUSIC_API_KEY, signal, onCharge: () => console.log("charged") },
);
```

- `audio` holds a FLAC, or an MP3 if ACE Music made no FLAC. `metadata.outputFormat` says which. Songs are 30 seconds to 6 minutes long, so cut out a shorter part yourself.
- To build a song around chords and a melody, pass `score` with the text that `writeAceMusicScore` from `@composer/ai-music/ace-music-score` writes. ACE Music follows it loosely.
- ACE Music doesn't write lyrics. With `forceInstrumental: false` and no `lyrics`, it throws before it asks for anything.
- `requestId` has to be new for each song: with the same one, you get the same song again.
- Most accounts make one song at a time. Another request waits for its turn, for 15 minutes at most.
- ACE Music can't cancel a song. After `signal` stops one, it is still charged, and `onCharge` is still called.

To make one song from the command line, put `ACE_MUSIC_API_KEY` in the `.env` file at the root of the repo, write the lyrics in a text file and run this from the root. It is a paid request.

```sh
node --env-file=.env packages/ai-music/scripts/make-ace-song.mjs my-song "90s R&B, a smooth female lead" lyrics.txt 60
```

## Tests

Tests pass their own `fetch`, so they never reach a paid service.

## Mureka

```ts
import { generateMurekaMusic } from "@composer/ai-music";

const { audio, metadata, sections } = await generateMurekaMusic(
  {
    requestId: crypto.randomUUID(),
    prompt: "90s R&B, warm Rhodes, a smooth female lead",
    lyrics: "[Verse]\nCity lights are low",
    musicLengthMs: 180_000,
  },
  { apiKey: process.env.MUREKA_API_KEY },
);
```

- It makes one song with Mureka V9.6, 2 to 5 minutes long. `audio` holds a FLAC, or an MP3 if there is no FLAC, and `metadata.outputFormat` says which.
- `addMurekaPart` uses V8. Give it the mix as an M4A or MP3, and it returns one instrument, as long as the mix. `murekaPartType` says whether Mureka writes that kind of instrument.
- `prompt` can have 1,024 characters. With a longer one, or with `forceInstrumental: false` and no `lyrics`, it throws before it asks for anything.
- `sections` says when each verse and chorus plays, if Mureka does.
- Most accounts make one song at a time. Another request waits for its turn, for 15 minutes at most.
- Mureka has no way to recognize a repeated request, so a request for a song is never sent twice after an error. Mureka can't cancel a song either: after `signal` stops one, it is still charged, and `onCharge` is still called.
