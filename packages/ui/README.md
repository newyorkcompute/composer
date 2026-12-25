# @composer/ui

Controls for music apps in React: a knob, a volume fader, level meters and a graph with points to drag. Dark and light follow the system. It is not published yet.

```tsx
import { Knob } from "@composer/ui";
import "@composer/ui/theme.css";
import "@composer/ui/controls.css";

<Knob
  label="Cutoff"
  scale={{ min: 20, max: 20_000, step: 1, default: 1000 }}
  value={cutoff}
  format={(hz) => `${hz} Hz`}
  onPreview={setCutoff}
  onCommit={save}
/>;
```

| Component | Is |
| --- | --- |
| `Knob` | A setting to drag, type, or change with the arrow keys. Double-click resets it, and Shift makes a drag finer |
| `KnobDial` | Only the drawing of a knob |
| `Fader` | A volume fader in dB, with marks and room for a meter |
| `LevelMeter` | A left and a right bar with peak marks. `createMeterReader` turns samples into the levels it shows |
| `Plot`, `PlotPoint` | A graph with a curve and a grid, and points to drag on it |

`onPreview` runs while someone drags, and `onCommit` once when they let go, so each change can be one step to undo.

Every color is a token in `theme.css`. To give one control its own color, set `--track-accent` on it or anything around it. The styles don't need Tailwind.

## A fader with a meter

```tsx
import { createMeterReader, Fader, LevelMeter, normalizeMeterSamples } from "@composer/ui";

const analyser = audioContext.createAnalyser();
const samples = new Float32Array(analyser.fftSize);
const readFrame = createMeterReader(
  () => {
    analyser.getFloatTimeDomainData(samples);
    return normalizeMeterSamples(samples);
  },
  () => isPlaying(),
);

<Fader
  label="Volume"
  value={db}
  text={`${db} dB`}
  min={-60}
  max={6}
  step={0.5}
  marks={[0, -12, -24, -48]}
  meter={<LevelMeter meterId="mix" title="Mix level" orientation="vertical" readFrame={readFrame} />}
  onPreview={setDb}
  onCommit={save}
  onReset={() => save(0)}
  onCancel={() => setDb(savedDb)}
/>;
```

- Make `readFrame` once for each meter, not on every render, because it remembers the peaks.
- Give each meter its own `meterId`. All meters share one animation loop.
- An analyser mixes both sides into one. For a left and a right bar, split the sound first and pass `[left, right]` to `normalizeMeterSamples`.
- Meters are hidden from screen readers. `text` is what they read for the fader.

## A graph

```tsx
import { curvePath, gridPath, Plot, PlotPoint } from "@composer/ui";

<Plot
  grid={gridPath([25, 50, 75], [50])}
  curve={curvePath((x) => 50 - 30 * Math.sin((x / 100) * Math.PI))}
  labels={[{ text: "1 kHz", x: 50, y: 95 }]}
>
  <PlotPoint
    label="Middle"
    x={50}
    y={20}
    onBegin={begin}
    onDrag={(x, y) => preview(x, y)}
    onNudge={(right, up) => nudge(right, up)}
    onReset={reset}
    onCommit={commit}
    onCancel={cancel}
  />
</Plot>;
```

Every position is in percent of the graph, from its top left, so turning them into hertz or decibels is up to you.

## Credits

`Knob` and its dial are adapted from [audio/ui](https://github.com/ouestlabs/audio-ui), copyright © 2025 Ouest Labs, MIT License. Anything that ships this package has to show that credit.
