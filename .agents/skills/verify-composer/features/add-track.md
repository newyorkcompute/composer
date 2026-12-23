# Add a track

Add track creates an empty MIDI or audio track and selects it. The new track shows up in the track list immediately.

## Sub-features

- `add-midi`: create `MIDI 1` from the Add menu.
- `add-audio`: create `Audio 1` from the Add menu.

## How to get to it (user POV)

- Click Add track above the track headers, then New MIDI track.
- Click Add, then New audio track.
- Import MIDI… and Import audio… are in the same menu and open a native file dialog.

## Driving it with control-composer

Preconditions:

- `doctor` reports `transport: true`.
- The track list has no group named `MIDI 1 track` or `Audio 1 track`.
- Stay on the in-app menu items. Do not choose Import.

- **Open the menu.** Click Add. Run `node .agents/skills/verify-composer/control-composer.mjs click --role button --name "Add track or import"`. A following snapshot includes `menuitem "New MIDI track"` and `menuitem "New audio track"`.
- **Add MIDI.** Choose New MIDI track. Run `node .agents/skills/verify-composer/control-composer.mjs click --role menuitem --name "New MIDI track"`. A later snapshot includes `group "MIDI 1 track"` and `button "Mute track"`.
- **Proof.** Capture the track list. Run `node .agents/skills/verify-composer/control-composer.mjs snapshot --path evidence/add-track/midi.txt` and `node .agents/skills/verify-composer/control-composer.mjs screenshot --path evidence/add-track/midi.png`. Both show MIDI 1.
- **Add audio.** Open Add again and choose New audio track. Run `node .agents/skills/verify-composer/control-composer.mjs click --role button --name "Add track or import"` and `node .agents/skills/verify-composer/control-composer.mjs click --role menuitem --name "New audio track"`. The snapshot includes `group "Audio 1 track"`.

## Gotchas

- The menu items are absent until Add is open. A click on New MIDI track before that click fails closed.
- Import MIDI… and Import audio… leave the page and open an OS dialog this harness cannot drive. Skip them and say they were not reached.
- The next MIDI track on a project that already has one is named MIDI 2. Start from the blank project when the recipe says MIDI 1.
- Undo removes the track. A proof that undoes before the screenshot does not show the track.
