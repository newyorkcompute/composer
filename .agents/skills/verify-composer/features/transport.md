# Transport

Transport starts and stops playback, loops a cycle, and toggles the metronome from the top bar of an empty project.

## Sub-features

- `transport-play`: start playback. The Play button becomes Stop.
- `transport-stop`: stop playback. Stop becomes Play.
- `transport-cycle`: toggle cycle on and off.
- `transport-metronome`: toggle the metronome on and off.

## How to get to it (user POV)

- Click Play in the transport bar. Click Stop to stop. Space does the same when focus is outside a text field.
- Click the cycle button. The accessible name is Enable cycle, then Disable cycle.
- Click the metronome button, labeled Metronome.

## Driving it with control-composer

Preconditions:

- `doctor` reports `transport: true` on this run’s user-data directory.
- The project is the blank Untitled session, so Play is enabled.
- Evidence paths below sit inside that run’s `evidenceDir`.

- **Play.** Click Play. Run `node .agents/skills/verify-composer/control-composer.mjs click --role button --name "Play"`. `after.name` is `Stop`.
- **Show playing.** Capture the playing window. Run `node .agents/skills/verify-composer/control-composer.mjs snapshot --path evidence/transport/playing.txt` and `node .agents/skills/verify-composer/control-composer.mjs screenshot --path evidence/transport/playing.png`. The snapshot lists `button "Stop"`.
- **Stop.** Click Stop. Run `node .agents/skills/verify-composer/control-composer.mjs click --role button --name "Stop"`. `after.name` is `Play`.
- **Cycle.** Turn cycle on, then off. Run `node .agents/skills/verify-composer/control-composer.mjs click --role button --name "Enable cycle"`. `after.pressed` is `true` and the name under the pointer is `Disable cycle`. Then run `node .agents/skills/verify-composer/control-composer.mjs click --role button --name "Disable cycle"`. `after.pressed` is `false`.
- **Metronome.** Turn the metronome on, then off. Run `node .agents/skills/verify-composer/control-composer.mjs click --role button --name "Metronome"`. `after.pressed` is `true`. Run the same command again. `after.pressed` is `false`.
- **Keyboard stop.** With playback running, press Space. Run `node .agents/skills/verify-composer/control-composer.mjs press Space`, then snapshot. The transport button reads `Play` when it was `Stop`, or `Stop` when it was `Play`.

## Gotchas

- Space types a character when a text field has focus. Click the transport background or press Escape before using Space as transport.
- The Play button has no separate `aria-pressed`. The name change to Stop is the state.
- Cycle and metronome keep a stable name only for the metronome. Cycle renames itself between Enable cycle and Disable cycle.
- DevTools is open in a detached window. Snapshots come from the page with Transport controls, not from `devtools://`.
- Recording is a different control, labeled Record, and asks for the microphone. Do not use it as transport proof.
