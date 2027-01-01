# @composer/ui

Controls for music apps in React: a knob, a volume fader, level meters, a graph with points to drag, and the buttons, menus and dialogs around them. Dark and light follow the system. It is not published yet.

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

Every color is a token in `theme.css`. To give one control its own color, set `--track-accent` on it or anything around it. The styles of these don't need Tailwind.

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

## Buttons, menus and dialogs

These are [shadcn/ui](https://ui.shadcn.com) controls in Composer's look:

- **Form fields:** `button`, `input`, `textarea`, `checkbox`, `radio-chips`, `select-field` and `slider`
- **Things that open:** `menu`, `popover`, `tooltip`, `dialog`, `toast` and `alert-dialog`, which has a ready `ConfirmAlertDialog`
- **Layout:** `tabs`, `scroll-area`, `separator` and `badge`

They need Tailwind 4. One import in your CSS brings Tailwind, the colors and the classes they use:

```css
@import "@composer/ui/tailwind.css";
```

```tsx
import { Button } from "@composer/ui/components/button";
import { Input } from "@composer/ui/components/input";

<Input type="email" aria-label="Email" size="xl" />
<Button size="xl">Join</Button>
<Button variant="outline" render={<a href="/pricing" />}>Pricing</Button>;
```

- `xl` is 48 px tall, for touch. The other sizes are for a dense desktop window.
- In Next.js, add `transpilePackages: ["@composer/ui"]` to `next.config`. `Button`, `Input`, `Textarea` and `buttonVariants` work in server components.

`ComposerLogo` from `@composer/ui/composer-logo` is Composer's logo. With `isPlaying`, a light crosses it. `variant="monochrome"` draws it in the color of the text around it. The app icon has the same variant, in `apps/desktop/assets`: `ComposerMonochromeDark.svg` and `ComposerMonochromeLight.svg`.

## Credits

The buttons, menus and dialogs are adapted from [shadcn/ui](https://github.com/shadcn-ui/ui), copyright © 2023 shadcn, MIT License.


`Knob` and its dial are adapted from [audio/ui](https://github.com/ouestlabs/audio-ui), copyright © 2025 Ouest Labs, MIT License. Anything that ships this package has to show that credit.
