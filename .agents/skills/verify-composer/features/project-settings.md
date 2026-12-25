# Project settings

Project settings edits tempo, time signature, key, scale, and length for the open project. The transport readout shows the committed tempo, time signature and key.

## Sub-features

- `settings-tempo`: change BPM from the tempo control. The readout updates after commit.
- `settings-tap-tempo`: tap along on **Tap**, at least 4 times. The field follows, and the tempo is set 2 seconds after the last tap, or when the popover closes.
- `settings-time-signature`: choose 3/4, 6/8 and others. The bar lines move and the music stays. In signatures over 8 the counter and the metronome count eighth notes, and the snap menu has no Beat, because 1/8 is the beat.
- `settings-key-scale`: change key and scale from the same popover. With the **Move the music to a new key** checkbox on, notes and audio move too.
- `settings-length`: change the project length in bars.

## How to get to it (user POV)

- Click the tempo readout, such as `120 BPM`, in the transport. The label is `Tempo 120 BPM. Open project settings`.
- Click the time signature readout, such as `4/4`. The label is `Time signature 4/4. Open project settings`.
- Click the key readout, such as `C Major`. The label is `Key C Major. Open project settings`.
- All three controls open the Project settings popover.

## Driving it with control-composer

Preconditions:

- `doctor` reports `transport: true`.
- Tempo is still 120, so the tempo button name is `Tempo 120 BPM. Open project settings`.

- **Open settings.** Click the tempo readout. Run `node .agents/skills/verify-composer/control-composer.mjs click --role button --name "Tempo 120 BPM. Open project settings"`. A snapshot includes `spinbutton "Tempo in BPM"`.
- **Set tempo.** Replace the tempo and commit. Run `node .agents/skills/verify-composer/control-composer.mjs fill --role spinbutton --name "Tempo in BPM" --value 128`. The transport button is now named `Tempo 128 BPM. Open project settings`.
- **Proof.** Capture the readout. Run `node .agents/skills/verify-composer/control-composer.mjs snapshot --path evidence/project-settings/tempo.txt` and `node .agents/skills/verify-composer/control-composer.mjs screenshot --path evidence/project-settings/tempo.png`. The snapshot contains `Tempo 128 BPM. Open project settings`.
- **Discard a draft.** Open settings, type in the tempo field, and press Escape before Enter. Run `node .agents/skills/verify-composer/control-composer.mjs press Escape`. The readout stays on the previously committed tempo.

## Gotchas

- Typing in the field does not change the project until Enter or blur. Assert the transport label, not the draft text alone.
- Escape discards an uncommitted tempo draft. Do not use Escape as the commit key.
- The key button’s accessible name includes the scale words, for example `Key C Major. Open project settings`. After a scale change, use the new name from a snapshot.
- Length is the spinbutton named `Project length in bars`. Committing it changes the arrangement length, which is a different proof from tempo.
