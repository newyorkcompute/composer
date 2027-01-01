# Drum pads

Twelve pads that take the place of the on-screen keyboard on a track that plays a drum kit.

## Sub-features

- `toggle`: the same transport button and Cmd/Ctrl+K as the on-screen keyboard. The button is called `Drum pads` on a drum track.
- `place`: beside the steps while they are open, and otherwise in a panel under everything else.
- `letters`: Q to R, A to F and Z to V hit the pads, and Shift makes a hit softer.
- `kit`: the menu above the pads changes the track's drum kit.
- `record`: with the steps of a clip open, drums go on the nearest step while the beat repeats. One Undo takes the whole recording away. Without them, a recording makes a new clip as usual.

## How to get to it (user POV)

- Select a drum track, then press `Drum pads` in the transport bar or Cmd/Ctrl+K.

## Driving it with control-composer

Preconditions: as for the [step sequencer](./step-sequencer.md), with the clip open.

- Open them: `click --role button --name "Drum pads"`. The `Drum pads` group appears beside the steps.
- Hit one: `press a`. The kick lights up.
- Record: `click --role button --name "Record"`, wait for the one-bar count-in, press letters, and click it again. The hits are on the steps.

## Gotchas

- While the pads are open, R hits the crash and doesn't record. Use the button.
- A hit lands on its step right after the song passes it, so an early one shows up a moment later.
- Pads answer to pointer events, and not to the DOM click of `click`.
