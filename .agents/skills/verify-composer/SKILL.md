---
name: verify-composer
description: "Drive the Composer Electron app the way a user does and capture proof. Use for /verify-composer, control-composer, or when a change to the desktop editor needs a real window, click, and screenshot."
---

# Verify Composer

Composer is an Electron desktop app. The primary surface is the arrangement window (transport, tracks, piano roll). There is no separate CLI for editing a project. This skill launches a disposable dev instance and drives the renderer over the Chrome DevTools Protocol.

The harness is `control-composer.mjs` in this directory. It talks to the window through `cdp.mjs`. `.cursor/skills` is a symlink to `.agents/skills`, so both paths reach the same file. Every command prints one JSON object on stdout and exits non-zero when it cannot do the work. The `next` field says what to run instead.

```bash
node .agents/skills/verify-composer/control-composer.mjs --help
```

## Launch

From a checkout with dependencies installed (`npm install` at the repo root) and Node.js >= 22.13 on `PATH`:

```bash
node .agents/skills/verify-composer/control-composer.mjs launch
```

That runs `electron-forge start` in `apps/desktop` with:

- `--remote-debugging-port` (default `9333`, override with `COMPOSER_VERIFY_PORT`)
- `--user-data-dir` set to `<root>/user-data`

`<root>` is `COMPOSER_VERIFY_ROOT` or `<os tmpdir>/composer-verify`. The user-data directory starts empty, so the window opens on the blank **Untitled** project (120 BPM, C major, 4/4, 32 bars, no tracks). No login and no seed project are required.

Ready means the JSON result has `"ok": true` and the page exposes a toolbar named `Transport controls`. A process that is merely listening is not ready. Launch waits up to 180 seconds, then stops the process it started and exits non-zero. The first dev start compiles the Vite renderer, so that wait is expected. If Electron opens the window before the renderer module runs, the root stays empty. Launch reloads that blank window and keeps waiting.

The same command works in a cloud container. Launch starts a virtual display with Xvfb where there is none, turns off Electron's sandbox for root, and stops the display in `cleanup`. Electron Forge downloads the Electron program if `npm ci` left it out. None of this needs a step of yours.

`launch --dry-run` prints the forge command and does not start anything.

Do not set `COMPOSER_DESKTOP_SMOKE`. That variable makes the app quit after a security check. The harness removes it from the child environment.

Dev builds also open detached DevTools. Ignore `devtools://` targets. Drive the page that contains `Transport controls`.

Two instances can run only with different roots and ports. The default root is shared. A second `launch` while the recorded pid is alive is refused. Quit that instance with `cleanup` before launching again. Do not kill a Composer process by name.

## Doctor

```bash
node .agents/skills/verify-composer/control-composer.mjs doctor
```

Run this before the first click and again after anything surprising. It checks, without clicking:

- the recorded pid is alive
- the debug port answers
- a non-DevTools page shows `Transport controls`
- `userDataDir` and `evidenceDir` are the ones from this run

A failure means this instance is not worth driving. `cleanup`, then `launch`, then `doctor`.

`info` prints the pid, port, user-data directory, log path, and evidence directory.

## Drive

Prefer accessible names over coordinates. Roles that matter in this app:

- `button` for transport, track mute/solo, menus, and undo
- `spinbutton` for tempo and project length (`input type="number"`)
- `menuitem` for New MIDI track and New audio track
- `menuitemradio` for snap choices
- `group` for a track header (`MIDI 1 track`)
- `slider` for Master volume

```bash
node .agents/skills/verify-composer/control-composer.mjs snapshot --path "$EVIDENCE/transport/before.txt"
node .agents/skills/verify-composer/control-composer.mjs click --role button --name "Play"
node .agents/skills/verify-composer/control-composer.mjs press Space
node .agents/skills/verify-composer/control-composer.mjs fill --role spinbutton --name "Tempo in BPM" --value 128
node .agents/skills/verify-composer/control-composer.mjs wait-settle
```

Files and mouse drags have commands too, so there is no need to write a Puppeteer or Playwright script for them:

```bash
node .agents/skills/verify-composer/control-composer.mjs drop --path loop.wav --at start
node .agents/skills/verify-composer/control-composer.mjs drag --role group --name "loop on loop, selected" --by 192,0
node .agents/skills/verify-composer/control-composer.mjs drag --role button --name "Move Filter" --to-role button --to-name "Move Reverb"
```

`drop` puts an audio or MIDI file below the last track, as a drag from the file manager does, and lists the controls that appeared. `drag` holds the mouse down on the middle of a control and moves it to another control, or by an offset in pixels. `movedBy` in its result is how far the control itself went. A 4/4 bar is 96 px wide at the zoom a new window opens with. See [Clips and devices](./features/clips-and-devices.md).

For a step that no command covers, connect `puppeteer-core` to the debug port and use the helpers in `apps/desktop/scripts/composer-app/controls.mjs`.

`click` scrolls the matching control into view, focuses it, and calls its DOM click. Icon buttons sit under tooltips, so a coordinate hit often lands on the tooltip instead of the control. The result includes that same control after the click. `Play` becomes `Stop`. `fill` focuses the field, replaces its text, and presses Enter, which is how tempo commits. `press` accepts `Space`, `Enter`, `Escape`, `Tab`, `F10`, `ArrowRight`, a single letter, or one modifier plus a key (`Meta+Comma`, `Shift+F10`). Several chords run in order: `press Shift+F10 ArrowRight`. `--path` on `click` or `press` saves a screenshot in that same session, before the debug connection closes.

`snapshot` lists role, accessible name, `aria-pressed`, and disabled. A name matches the `aria-label` when one is set, otherwise the visible text or its first line. If more than one control matches, click does nothing and lists the matches.

Read `features/README.md` before choosing a journey. Drive the entry point the feature file names. A proof that uses a different path does not cover the one you skipped.

## Evidence

Write proof under the run's `evidenceDir` (from `doctor` or `info`). Suggested layout: `evidence/<feature-id>/<entry>.png` and a matching `.txt` snapshot. Cleanup never deletes that directory.

For a UI proof, capture both the action and the resulting state:

- the `click` or `fill` JSON (`before` and `after`, or the committed value)
- a snapshot taken after the action
- a screenshot of the same moment

Check a second user-visible surface when the feature changes project state. Tempo proof is the transport label `Tempo 128 BPM. Open project settings`. Mute proof is `aria-pressed` on Mute, then Undo returning it to off. Do not treat a click response alone as proof.

Do not drive native file dialogs (`Import MIDI…`, `Import audio…`, Open, Save) in this harness. Those are OS windows outside the page. To get audio or MIDI into the song, use `drop`. Record that entry as unverified rather than substituting a store update.

Playback, recording, and export call real local audio and file code. There is no test-only shortcut in this harness. Recording asks for the microphone and is out of scope for a default proof. Metronome and transport clicks are in-app and safe on the disposable user-data directory.

## Cleanup

```bash
node .agents/skills/verify-composer/control-composer.mjs cleanup
```

This signals the forge process and every process started with this run's `--user-data-dir`, removes that `user-data` directory, and deletes `run.json`. Electron can outlive the forge parent, so cleanup identifies it by that directory rather than by the app name. It does not remove `evidenceDir`. `cleanup --dry-run` prints those steps and does not perform them.

After a failed launch or a failed drive, run cleanup before starting another attempt so the port and user-data directory do not linger. Confirm the proof files are still on disk after cleanup.

## Helpers

The only helper to run is the CLI:

```bash
node .agents/skills/verify-composer/control-composer.mjs launch
node .agents/skills/verify-composer/control-composer.mjs doctor
node .agents/skills/verify-composer/control-composer.mjs snapshot
node .agents/skills/verify-composer/control-composer.mjs screenshot --path evidence/window.png
node .agents/skills/verify-composer/control-composer.mjs click --role button --name "Play"
node .agents/skills/verify-composer/control-composer.mjs cleanup
```

App stdout and stderr for the session are appended to `<root>/forge.log`.

## Maintenance

When the editor changes, run `/maintain-verification-skill` so this map stays aligned with the window.
