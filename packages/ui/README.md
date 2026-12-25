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

## Credits

`Knob` and its dial are adapted from [audio/ui](https://github.com/ouestlabs/audio-ui), copyright © 2025 Ouest Labs, MIT License. Anything that ships this package has to show that credit.
