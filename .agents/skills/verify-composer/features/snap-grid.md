# Snap grid

Snap grid chooses how arrangement edits align: bar, beat, 1/4 beat, or off. The trigger shows the current choice.

## Sub-features

- `snap-open`: open the snap menu from the arrangement toolbar.
- `snap-bar`: set the grid to Bar. The trigger reads `Snap grid: Bar`.
- `snap-off`: set the grid to Off. The trigger reads `Snap grid: Off`.

## How to get to it (user POV)

- Click the snap control in the arrangement toolbar. On a fresh project it reads `Snap 1/4` and its accessible name is `Snap grid: 1/4`.
- Choose Bar, Beat, 1/4, or Off.

## Driving it with control-composer

Preconditions:

- `doctor` reports `transport: true`.
- The snap trigger is still the default `Snap grid: 1/4`.

- **Open the menu.** Click the snap trigger. Run `node .agents/skills/verify-composer/control-composer.mjs click --role button --name "Snap grid: 1/4"`. A snapshot includes `menuitemradio "Bar"`.
- **Choose Bar.** Click Bar. Run `node .agents/skills/verify-composer/control-composer.mjs click --role menuitemradio --name "Bar"`. The trigger’s accessible name becomes `Snap grid: Bar`.
- **Proof.** Capture the toolbar. Run `node .agents/skills/verify-composer/control-composer.mjs snapshot --path evidence/snap-grid/bar.txt` and `node .agents/skills/verify-composer/control-composer.mjs screenshot --path evidence/snap-grid/bar.png`. The snapshot contains `button "Snap grid: Bar"`.
- **Turn snap off.** Open `Snap grid: Bar` and choose Off. Run `node .agents/skills/verify-composer/control-composer.mjs click --role button --name "Snap grid: Bar"` and `node .agents/skills/verify-composer/control-composer.mjs click --role menuitemradio --name "Off"`. The trigger reads `Snap grid: Off`.

## Gotchas

- The radio items are not in the page until the menu is open.
- Each radio row also shows a description such as `Snap to bar lines`. Matching uses the first line, `Bar`, when that is the accessible name’s first line.
- The default is 1/4, not Bar. A recipe that clicks `Snap grid: Bar` before changing the grid will miss.
- Snap is session state. A new launch starts at 1/4 again.
