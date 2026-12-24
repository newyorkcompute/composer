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
| `trackPitch`, `findNotes`, `roundToKey` | The notes of one voice or instrument, from audio at `PITCH_SAMPLE_RATE` |
| `integratedLoudness`, `peakLevel` | Loudness in LUFS, from audio at 48 kHz, and the highest sample |

Decode the audio and start any worker yourself. The analysis is heavy, so run it off the main thread.

## Credits

The pitch model is SwiftF0, under the MIT license ([credits](src/swift-f0/CREDITS.md)). The chord weights were learned from datasets under CC BY 4.0 and CC BY 3.0 ([credits](src/chord-weights/CREDITS.md)). Anything that ships this package has to show both credits.
