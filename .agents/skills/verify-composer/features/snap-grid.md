# Snap grid

Snap grid chooses how arrangement and piano-roll edits, and the playhead when it is placed on the ruler, align: bar, beat, 1/8, 1/8T (triplets), 1/16, 1/16T, 1/32, or off. The trigger shows the current choice.

## Sub-features

- `snap-open`: open the snap menu from the arrangement toolbar.
- `snap-bar`: set the grid to Bar. The trigger reads `Snap Bar`.
- `snap-off`: set the grid to Off. The trigger reads `Snap Off`.

## How to get to it (user POV)

- Click the snap control in the arrangement toolbar. On a fresh project it reads `Snap 1/16`, which is also its accessible name.
- Choose any grid from Bar to 1/32, or Off.

## Driving it with control-composer

Preconditions:

- `doctor` reports `transport: true`.
- The snap trigger is still the default `Snap 1/16`.

- **Open the menu.** Click the snap trigger. Run `node .agents/skills/verify-composer/control-composer.mjs click --role button --name "Snap 1/16"`. A snapshot includes `menuitemradio "Bar"`.
- **Choose Bar.** Click Bar. Run `node .agents/skills/verify-composer/control-composer.mjs click --role menuitemradio --name "Bar"`. The trigger’s accessible name becomes `Snap Bar`.
- **Proof.** Capture the toolbar. Run `node .agents/skills/verify-composer/control-composer.mjs snapshot --path evidence/snap-grid/bar.txt` and `node .agents/skills/verify-composer/control-composer.mjs screenshot --path evidence/snap-grid/bar.png`. The snapshot contains `button "Snap Bar"`.
- **Turn snap off.** Open `Snap Bar` and choose Off. Run `node .agents/skills/verify-composer/control-composer.mjs click --role button --name "Snap Bar"` and `node .agents/skills/verify-composer/control-composer.mjs click --role menuitemradio --name "Off"`. The trigger reads `Snap Off`.

## Gotchas

- The radio items are not in the page until the menu is open.
- Each radio row also shows a description such as `Snap to bar lines`. Matching uses the first line, `Bar`, when that is the accessible name’s first line.
- The default is 1/16, not Bar. A recipe that clicks `Snap Bar` before changing the grid will miss.
- Holding Cmd (Ctrl elsewhere) while dragging a clip, a note or the playhead ignores the grid.
- Snap is session state. A new launch starts at 1/16 again.
