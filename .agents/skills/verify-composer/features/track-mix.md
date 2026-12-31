# Track mix

Track mix mutes or solos a track from its header. Undo returns the track to the previous mix state.

## Sub-features

- `mix-mute`: mute and unmute the selected track. The button reports pressed.
- `mix-solo`: solo and unsolo the selected track.
- `mix-undo`: undo a mute from the transport Undo button.

## How to get to it (user POV)

- Add a track, then click M on that track header. The button is named Mute track, and it is pressed while the track is muted.
- Click S on that header. The button is named Solo track, and it is pressed while the track is soloed.
- Click Undo in the transport after a mute.
- Click Mixer below the arrangement, or press X, for all channels side by side. Each strip is a group such as `Bass channel`, and the last is `Master channel`.

## Driving it with control-composer

Preconditions:

- `doctor` reports `transport: true`.
- A MIDI track exists. If the track list has no `group "MIDI 1 track"`, follow [Add a track](./add-track.md) for `add-midi` first.
- Undo is available after that add or after the mute. The transport button is named Undo.

- **Mute.** Click Mute track. Run `node .agents/skills/verify-composer/control-composer.mjs click --role button --name "Mute track"`. `after.pressed` is `true`.
- **Solo.** Click Solo track. Run `node .agents/skills/verify-composer/control-composer.mjs click --role button --name "Solo track"`. `after.pressed` is `true`.
- **Undo mute.** Click Undo until Mute is released. Run `node .agents/skills/verify-composer/control-composer.mjs click --role button --name "Undo"`. A snapshot shows `button "Mute track"` with `pressed=false` when the mute action was the one undone. If Undo first restores solo, click Undo once more.
- **Proof.** Capture the header after mute, before undo. Run `node .agents/skills/verify-composer/control-composer.mjs snapshot --path evidence/track-mix/muted.txt` and `node .agents/skills/verify-composer/control-composer.mjs screenshot --path evidence/track-mix/muted.png`. The snapshot shows `Mute track` pressed.

## Gotchas

- Mute track is not on screen until a track exists. On the blank project the click fails closed. Add the track first and record that precondition.
- Several tracks each expose Mute track. With more than one track, click fails and lists the matches. Use a project with a single track, or mute before adding the second.
- While the mixer is open, each track has a second Mute track and Solo track there. Close the mixer first, or click fails and lists both.
- Undo also reverts Add track when that is the latest action. Mute after the track exists, then undo the mute, or the track disappears before the mix proof.
- Solo changes which tracks are audible. Mute proof is `aria-pressed`, not the absence of sound.
