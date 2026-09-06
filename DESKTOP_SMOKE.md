# Composer desktop smoke checklist

Run this checklist against both `npm run dev` and the packaged macOS application.

## Security and launch

- [ ] The application opens a single Composer window without a terminal or browser server.
- [ ] DevTools reports `window.process` and `window.require` as unavailable.
- [ ] The renderer can access only the typed `window.composer` preload API.
- [ ] No OpenAI key or arbitrary filesystem path is visible in renderer source or logs.
- [ ] Settings exposes OpenAI get/set/remove/test on `window.composer.settings` without returning the API key.

## Editor parity

- [ ] Playback starts on the first explicit Play action and stops cleanly.
- [ ] Record creates an audio or MIDI clip at the playhead, undo removes it, and denying microphone permission shows an explicit notice.
- [ ] Seeking from the ruler updates the transport and resumes safely when appropriate.
- [ ] Arrangement horizontal zoom and track-height zoom preserve the pointer anchor.
- [ ] Timeline, clip lanes, and track headers remain scroll-synchronized.
- [ ] Piano-roll notes can be created, moved, resized, and deleted.
- [ ] Piano-roll selected notes can have velocity changed from the header control.
- [ ] Piano-roll selected notes quantize to the active snap mode, and quantize is disabled when snap is off.
- [ ] Undo and redo restore piano-roll velocity and quantize edits.
- [ ] Undo and redo work from buttons, keyboard shortcuts, and the native Edit menu.
- [ ] Native Edit menu Undo/Redo enablement tracks history availability (and stays available while typing in text fields).
- [ ] MIDI and audio tracks can be added, renamed, muted, soloed, and removed.
- [ ] Per-track FX (EQ, compressor, reverb) can be enabled, bypassed, reset, and adjusted from the track header FX popover.
- [ ] Track automation (A button): show volume/pan lane, add at playhead, double-click lane, drag/nudge/delete points, lane enable/bypass, save/reopen preserves lanes, live playback and WAV/stem bounce follow automation.
- [ ] Enabled insert settings affect live playback on slider release and are included in WAV bounce and stem export.
- [ ] Composer previews can be generated, switched, applied, rejected, and regenerated.
- [ ] After applying MIDI generation, the generated clip and bar range stay selected for follow-up `editNotes` refinements (e.g. quieter hats).

## Native files and recovery

- [ ] MIDI import uses a native picker and creates a playable clip.
- [ ] MIDI export uses a native save dialog and produces a readable `.mid` file.
- [ ] WAV bounce/export uses a native save dialog and produces a playable `.wav` of the audible mix.
- [ ] Audio import copies the source file into the project's `assets/` directory.
- [ ] New, Open, Save, and Save As use native desktop workflows.
- [ ] A saved project reopens with MIDI notes, track settings, and copied audio intact.
- [ ] Moving the entire project folder does not break relative audio references.
- [ ] Missing audio assets fail safely without crashing playback.
- [ ] Malformed or unsupported `project.composer` files show an actionable error.
- [ ] Closing a dirty project prompts to save, discard, or cancel.
- [ ] An interrupted session offers the latest autosave for recovery.

## Packaged build

- [ ] `npm run package:mac` produces an unsigned local macOS DMG and ZIP.
- [ ] The installed packaged app launches without a development server.
- [ ] Playback and native file dialogs work in the packaged app.
- [ ] The production Content Security Policy blocks unexpected scripts and connections.
