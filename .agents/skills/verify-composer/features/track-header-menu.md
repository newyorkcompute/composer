# Track header menu

Right-clicking a track header opens track actions: reassign instrument, add a track underneath, duplicate settings, rename, and delete.

## Sub-features

- `header-menu-open`: the menu lists Reassign Track, New Audio Track, New MIDI Track, and Rename Track.
- `header-menu-add`: New MIDI Track inserts `MIDI 1` under the clicked header and selects it.
- `automation-menu`: the A button opens volume and pan rows with the point count separated from the label.

## How to get to it (user POV)

- Add a track, then right-click that track header.
- Focus the track header and press Shift+F10.
- Click A on the track header to open automation.
- Select a track and press the A key to show its automation. Selecting another track's header moves it there, and A hides it.

## Driving it with control-composer

Preconditions:

- `doctor` reports `transport: true`.
- A MIDI track exists. If the track list has no `group "MIDI 1 track"`, follow [Add a track](./add-track.md) for `add-midi` first.

- **Open the header menu.** Right-click is a pointer action this harness drives as a click on the row only when a context menu is already the target. Prefer the keyboard. Focus the row, then press Shift+F10. Run `node .agents/skills/verify-composer/control-composer.mjs click --role group --name "MIDI 1 track"` and `node .agents/skills/verify-composer/control-composer.mjs press Shift+F10`. A following snapshot includes `menuitem "Reassign Track"`, `menuitem "New Audio Track"`, `menuitem "New MIDI Track"`, and `menuitem "Rename Track"`.
- **Add underneath.** Choose New MIDI Track. Run `node .agents/skills/verify-composer/control-composer.mjs click --role menuitem --name "New MIDI Track"`. A later snapshot includes `group "MIDI 2 track"`.
- **Open automation.** Click A. Run `node .agents/skills/verify-composer/control-composer.mjs click --role button --name "MIDI 1 automation"`. A snapshot includes `button "Show Volume 0/512"` and `button "Hide lane"`.
- **Proof.** Capture the open header menu and the automation panel. Run `node .agents/skills/verify-composer/control-composer.mjs snapshot --path evidence/track-header-menu/menu.txt` and `node .agents/skills/verify-composer/control-composer.mjs screenshot --path evidence/track-header-menu/menu.png` while the menu is open. Repeat with `evidence/track-header-menu/automation.txt` and `evidence/track-header-menu/automation.png` while the A panel is open.

## Gotchas

- The blank project has no track row. Add MIDI 1 before opening the header menu.
- New MIDI Track from this menu is named from existing MIDI tracks, so a project that already has MIDI 1 creates MIDI 2.
- The automation button name includes the track name, the target, and the point count once a lane is showing. On a fresh track it is `MIDI 1 automation`.
- Show Volume's accessible name includes the point count, `Show Volume 0/512`.
