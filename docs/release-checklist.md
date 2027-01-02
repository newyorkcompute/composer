# Release checklist

Run this against both `npm run dev` and the packaged macOS application.

## Security and launch

- [ ] The application opens a single Composer window without a terminal or browser server.
- [ ] DevTools reports `window.process` and `window.require` as unavailable.
- [ ] The renderer can access only the typed `window.composer` preload API.
- [ ] No API key or arbitrary filesystem path is visible in renderer source or logs.
- [ ] Settings can save, test, and remove OpenAI, Claude, Gemini, and ElevenLabs keys, and never shows a saved key.

## Editor parity

- [ ] Playback starts on the first explicit Play action and stops cleanly.
- [ ] Record creates an audio or MIDI clip at the playhead, undo removes it, and denying microphone permission shows an explicit notice.
- [ ] With wired headphones, **Hear yourself** plays your voice back at once, through the effects of the selected track. Unplugging them turns it off with a notice, and nothing howls.
- [ ] Dictate in the chat asks for the microphone, Send sends the words, the check mark puts them in the box without sending them, and Cancel uploads nothing.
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
- [ ] Every effect in the Devices tab can be added, reordered, turned off, reset, removed, and adjusted. The track header FX button opens the tab. EQ points can be dragged, and the live spectrum moves behind them during playback. Delay times follow the song's tempo.
- [ ] Tracks can be grouped, and the group's fader and effects change all of them. Ungroup restores them.
- [ ] A shared reverb or delay takes sound from the tracks sent to it, live and in the WAV export.
- [ ] Effects on **Master** change the whole mix, live and in the WAV export.
- [ ] The **Mixer** button and the X key open the mixer. Its faders and pan knobs are heard while they are dragged, every meter moves during playback, Master included, and one Undo takes back a drag.
- [ ] Dark, Light and Match system change the whole window, waveforms included.
- [ ] Track automation (A button): show a volume, pan or effect setting lane, add at playhead, double-click lane, drag/nudge/delete points, lane enable/bypass, save/reopen preserves lanes, live playback and WAV/stem bounce follow automation.
- [ ] Enabled insert settings affect live playback on slider release and are included in WAV bounce and stem export.
- [ ] Everything the chat makes or changes (MIDI, note edits, audio, stems, several layers at once) lands on the timeline when its reply ends, with no Apply step, and one Undo takes it back.
- [ ] After the chat writes MIDI, the new clip and bar range stay selected for follow-up `editNotes` refinements (e.g. quieter hats).

## Loops and playback

- [ ] **Fit song** shows the whole song, and the waveforms follow the new zoom.
- [ ] Recording with the cycle on makes one clip with a take for each pass.
- [ ] Generated audio is listed under **Generated** in the Browser of another project, and can be dragged in.
- [ ] A loop dragged in from the Browser matches the project tempo, and **Original speed** switches it back.
- [ ] A matched loop, a recording and a generated song follow a project tempo change. An import without a clear beat keeps its speed.
- [ ] Asking the chat for another key moves notes and audio by the same amount and leaves drums alone. In Project settings, **Move the music to a new key** does the same.
- [ ] A cycled loop repeats without a gap or drift.
- [ ] Moving, trimming, and splitting clips during playback does not stop the music.

## AI audio

These use paid requests. Run them with your own keys.

- [ ] Google Lyria generates a song, and it lands on the timeline at the project tempo.
- [ ] A Lyria layer shows its cost and the tracks it uploads first, then lands on its own track in time.
- [ ] A sung layer lands on its own track, and its lyrics show in the audio editor.
- [ ] **Go back to before this** returns the song and the chat, and **Bring it all back** undoes that.
- [ ] Editing selected bars leaves the rest of the clip unchanged.
- [ ] Stop cancels a request, and nothing is added.
- [ ] Undo removes each generated clip and any track it added.
- [ ] ElevenLabs generates a clip and splits it into stems.
- [ ] **Separate stems** splits a clip with no key saved, the packaged app included, and **Stop splitting** ends it.
- [ ] "Try another" adds a take to the clip. Switching takes while the song plays stays in time and at the same loudness, and takes survive save and reopen.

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
- [ ] Changes to a saved project are in it after a crash, without Save.
- [ ] An interrupted session of a song that was never saved offers the latest autosave for recovery.
- [ ] File > Go Back to Version brings an older version back, and Undo returns to the latest one.

## Packaged build

- [ ] `npm run package:mac` produces an unsigned local macOS DMG and ZIP.
- [ ] The installed packaged app launches without a development server.
- [ ] Playback and native file dialogs work in the packaged app.
- [ ] The production Content Security Policy blocks unexpected scripts and connections.
