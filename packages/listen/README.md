# @composer/listen

Finds the tempo, key, chords, notes, hits and loudness of recorded audio. It works on plain `Float32Array` samples, so it runs in a browser, a worker or Node. It is not published yet.

```ts
import { detectChords, detectKey, downsampleMono, mergeChannelsToMono } from "@composer/listen";

const mono = downsampleMono(mergeChannelsToMono(channels), sampleRate, 22_050);
const key = await detectKey(mono, 22_050); // { pitchClass: "C", scale: "major", confidence: 0.88 }
const chords = await detectChords(mono, 22_050); // null when no chord is clear
```

| Function | Finds |
| --- | --- |
| `runAudioDspAnalysis` | Tempo, key and chords in one go, plus level, silence, brightness and where sections change |
| `detectKey`, `detectChords` | The key, and major or minor chords with their times |
| `detectLoopTempo` | The tempo and length in beats of a loop |
| `detectHits`, `fitBeatGrid` | Where each hit starts, and the steady beat that fits the hits |
| `detectDrums` | Each kick, snare and hi-hat hit, best from a drum stem |
| `hearBass` | The notes of a bass, down to its lowest string, from audio at `PITCH_SAMPLE_RATE` |
| `trackPitch`, `findNotes`, `roundToKey` | The notes of one voice or instrument, from audio at `PITCH_SAMPLE_RATE` |
| `integratedLoudness`, `peakLevel` | Loudness in LUFS, from audio at 48 kHz, and the highest sample |

Decode the audio and start any worker yourself. The analysis is heavy, so run it off the main thread.

A detector answers `null`, or an empty list, when the audio doesn't say. A `confidence` goes from 0 to 1. A key can come out as its relative major or minor, because the two share every note, and chords are only ever major or minor.

## Turn a melody into notes

```ts
import {
  downsampleMono,
  findNotes,
  mergeChannelsToMono,
  PITCH_SAMPLE_RATE,
  roundToKey,
  trackPitch,
} from "@composer/listen";

const voice = downsampleMono(mergeChannelsToMono(channels), sampleRate, PITCH_SAMPLE_RATE);
const notes = roundToKey(findNotes(trackPitch(voice)));
// [{ startSeconds: 0.5, endSeconds: 0.98, pitch: 60 }, …]
```

It hears one note at a time, so give it a single voice or instrument.

## Find the tempo of a loop

```ts
import { detectLoopTempo, mergeChannelsToMono } from "@composer/listen";

const tempo = detectLoopTempo(
  {
    name: "Dusty drums.wav",
    durationSeconds: channels[0].length / sampleRate,
    mono: mergeChannelsToMono(channels),
    sampleRate,
  },
  4, // beats per bar
); // { bpm: 120, beats: 16 }
```

A tempo in the name, such as "90 bpm", wins over the sound.

## Size

The index includes the pitch model, which is large. If you don't need it, import single files, such as `@composer/listen/key-detection`.

## Credits

The pitch model is SwiftF0, under the MIT license ([credits](src/swift-f0/CREDITS.md)). The chord weights were learned from datasets under CC BY 4.0 and CC BY 3.0 ([credits](src/chord-weights/CREDITS.md)). Anything that ships this package has to show both credits.
