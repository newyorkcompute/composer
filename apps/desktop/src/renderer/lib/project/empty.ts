import {
  createDefaultMeterMap,
  createDefaultTempoMap,
} from "@composer/desktop/shared/tempo-meter-map";
import type { Project } from "./types";

const EMPTY_TEMPO = 120;
const EMPTY_TIME_SIGNATURE = { beatsPerBar: 4, beatUnit: 4 } as const;

/** Default blank session shown for new projects and during startup bootstrap. */
export const EMPTY_PROJECT: Project = {
  id: "proj-new",
  name: "Untitled",
  tempo: EMPTY_TEMPO,
  key: "C",
  scale: "major",
  timeSignature: EMPTY_TIME_SIGNATURE,
  tempoMap: createDefaultTempoMap(EMPTY_TEMPO, () => "empty-tempo-origin"),
  meterMap: createDefaultMeterMap(EMPTY_TIME_SIGNATURE, () => "empty-meter-origin"),
  lengthBars: 32,
  masterVolume: 1,
  sections: [],
  selection: {
    trackIds: [],
    clipIds: [],
    noteIds: [],
    barRange: null,
  },
  tracks: [],
};