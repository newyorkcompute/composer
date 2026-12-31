# @composer/song

A song as plain data, and the rules for changing it: tracks, clips, notes, sections, groups, devices and automation. It has undo, can show a change before it is applied, and reads and writes Composer's project files. It makes no sound and draws nothing, so it runs in a browser, a worker or Node. It is not published yet.

```ts
import {
  createClipId,
  createEmptyMidiTrack,
  createInitialStore,
  createNoteId,
  EMPTY_PROJECT,
  projectReducer,
} from "@composer/song";

let store = createInitialStore(EMPTY_PROJECT);

const bass = createEmptyMidiTrack("Bass");
store = projectReducer(store, { type: "ADD_MIDI_TRACK", track: bass });

store = projectReducer(store, {
  type: "COMMIT_PATCHES",
  patches: [
    {
      type: "addMidiClip",
      trackId: bass.id,
      clip: {
        id: createClipId(),
        trackId: bass.id,
        name: "Intro",
        startBeat: 0,
        durationBeats: 4,
        locked: false,
        notes: [{ id: createNoteId(), pitch: 36, startBeat: 0, durationBeats: 1, velocity: 100 }],
      },
    },
  ],
});

store.committed.tracks[0].clips.length; // 1
store = projectReducer(store, { type: "UNDO" });
store.committed.tracks[0].clips.length; // 0
```

`projectReducer` never changes what you pass it, so it also works with React's `useReducer`.

## The model

- A `Project` has tracks, and a track has clips. A MIDI clip has notes, and an audio clip names a file in `assetPath`.
- Positions and lengths are in beats. A beat is a quarter note in every time signature, so a bar of 6/8 has 3.
- A note's `startBeat` counts from the start of the song, not of its clip.
- Bars count from 0, and a range of bars ends before its `endBar`.
- `volume` and `gain` are linear, where 1 leaves the sound as it is. `pan` goes from -1 to 1.

[`types.ts`](src/types.ts) describes every field.

## Change a song

There are two ways to say what should change:

- A `StoreAction` is what someone does in the editor, such as `SET_TEMPO`, `REMOVE_TRACKS` or `UNDO`. Give it to `projectReducer`.
- A `ProjectPatch` is one change to the song itself, such as `addMidiClip` or `setChannelMix`. `applyPatches` applies a list to a `Project` when you don't need undo, and `COMMIT_PATCHES` applies one as a single step to undo.

Undo goes back 50 steps.

## Preview a change

Offer one or more versions of a change, such as those an AI suggests, before anything is applied:

```ts
import { createInitialStore, projectReducer, resolveProject } from "@composer/song";

let store = createInitialStore();

store = projectReducer(store, {
  type: "START_PREVIEW",
  transaction: {
    activeTakeId: "slower",
    takes: [{ id: "slower", name: "Slower", patches: [{ type: "setTempo", tempo: 90 }] }],
  },
});

resolveProject(store).tempo; // 90, what to show and play
store.committed.tempo; // 128, still the song

store = projectReducer(store, { type: "APPLY_PREVIEW" }); // or REJECT_PREVIEW
```

## Save and open

```ts
import { EMPTY_PROJECT } from "@composer/song";
import { createProjectFile, parseProjectFile } from "@composer/song/project-file";

const text = JSON.stringify(createProjectFile(EMPTY_PROJECT));
const { project } = parseProjectFile(JSON.parse(text));
```

`parseProjectFile` also opens files from older versions, and throws when a file isn't valid. `safeParseProjectFile` returns the error instead. The file names the audio but doesn't hold it, so save that next to it.

## More

The parts below have a file each. Import them as `@composer/song/<file>`.

| File | Has |
| --- | --- |
| `track-inserts` | Composer's own devices, with the range and default of each setting. `createTrackInsert("reverb")` makes one |
| `track-automation` | Curves that move volume, pan or a device's setting |
| `change-key`, `change-tempo`, `change-time-signature`, `insert-bars` | Changes to the whole song that keep its parts together |
| `clip-edit`, `clip-crossfades`, `clip-reverse` | Moving, copying, splitting, trimming and reversing clips, and fades where two overlap |
| `clip-loop` | The notes and audio that a repeating clip plays |
| `clip-takes`, `midi-clip-takes` | Several versions of one clip |
| `describe-changes` | What differs between two versions of a song, in words |
| `instruments`, `instrument-ids` | The names of Composer's instruments. Their sound is in the app |
