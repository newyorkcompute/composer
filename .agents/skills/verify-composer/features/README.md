# Composer verification map

This directory is the maintained source for verifying Composer’s user-facing editor. Read the index before driving the app, then use the matching feature file as the recipe.

## Baseline preconditions

- Dependencies are installed at the repo root.
- Launch with `node .agents/skills/verify-composer/control-composer.mjs launch`.
- The instance uses an empty user-data directory and opens **Untitled** at 120 BPM.
- Run `doctor` and require `transport: true` plus the recorded `userDataDir`.
- Never drive an instance that this verification run did not start.
- A second default instance is refused. Parallel runs need their own `COMPOSER_VERIFY_ROOT` and `COMPOSER_VERIFY_PORT`.
- Put proof in the `evidenceDir` from `doctor`. Cleanup leaves that directory in place.

## Driving conventions

- Start every recipe from the baseline state unless its preconditions say otherwise.
- Prefer ARIA roles and accessible names. Number fields are `spinbutton`.
- Treat every command as literal. Keep quoted names and flags unchanged.
- Run actions through `node .agents/skills/verify-composer/control-composer.mjs`.
- Do not open native file dialogs from this harness.

## Proof and skip reporting

- Capture the user action and the resulting state, not only the final screen.
- UI proof includes the command JSON, an accessibility snapshot, and a screenshot.
- Record the feature ID and the entry point used with every artifact.
- Report an unreachable path with the attempted command and the unmet precondition.
- Do not report a skipped entry point as verified through a different path.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior. It then uses exactly four H2 sections in this order.

1. `Sub-features` lists short IDs with one line for each behavior.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with control-composer` starts with `Preconditions:` and uses labeled bullets that pair each user action with an exact command and observable result.
4. `Gotchas` lists traps that can waste or invalidate a verification run.

## Features

- [Transport](./transport.md) covers play, stop, cycle, and the metronome from the transport bar.
- [Add a track](./add-track.md) covers new MIDI and new audio tracks from the Add menu.
- [Clips and devices](./clips-and-devices.md) covers dropping a file, moving its clip, and adding and ordering a track's effects.
- [On-screen keyboard](./on-screen-keyboard.md) covers playing and recording notes with letter keys or the mouse.
- [Drum pads](./drum-pads.md) covers playing a drum track with letter keys or the mouse, and recording onto steps.
- [Project settings](./project-settings.md) covers tempo, key, scale, and length from the transport readout.
- [Step sequencer](./step-sequencer.md) covers making a beat on the grid of a drum clip.
- [Snap grid](./snap-grid.md) covers the arrangement snap menu.
- [Track mix](./track-mix.md) covers mute and solo on a track header, including undo.
- [Track header menu](./track-header-menu.md) covers the track-header context menu and the automation panel.
