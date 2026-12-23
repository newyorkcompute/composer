# On-screen keyboard

A piano under the arrangement that plays and records the selected MIDI track with letter keys or the mouse.

## Sub-features

- `toggle`: the transport button or Cmd/Ctrl+K opens and closes it.
- `letters`: A to ' play notes, Z and X change octave, C and V change velocity.
- `mouse`: clicking a key plays it, and dragging slides across keys.
- `record`: notes record like those of a MIDI keyboard.

## How to get to it (user POV)

- `On-screen keyboard` button in the transport bar.
- Cmd+K on macOS, Ctrl+K elsewhere.

## Driving it with control-composer

Preconditions: baseline state, no tracks.

- Open it: `click --role button --name "On-screen keyboard"`. The button reports `aria-pressed` true and the `On-screen keyboard` region appears.
- Give it a track: `click --role button --name "Add a MIDI track to play"`. The region shows `MIDI 1`.
- Raise the octave: `click --role button --name "Octave up"`. The octave reads `C5`.

## Gotchas

- `click` calls the DOM click, but piano keys answer to pointer events. Use Playwright's mouse over CDP to hear one.
- Letters type as usual while a text field, menu or dialog has focus.
- While it is open, S and other note letters no longer reach the app's shortcuts. R still records.
