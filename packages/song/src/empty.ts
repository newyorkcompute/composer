import type { Project } from "./types";

/** Default blank session shown for new projects and during startup bootstrap. */
export const EMPTY_PROJECT: Project = {
  id: "proj-new",
  name: "Untitled",
  tempo: 120,
  key: "C",
  scale: "major",
  timeSignature: { beatsPerBar: 4, beatUnit: 4 },
  lengthBars: 32,
  masterVolume: 1,
  masterInserts: [],
  masterAutomation: [],
  groups: [],
  sharedEffects: [],
  sections: [],
  selection: {
    trackIds: [],
    clipIds: [],
    noteIds: [],
    barRange: null,
  },
  tracks: [],
};