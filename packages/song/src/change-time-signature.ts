import { automationChannels } from "./device-channel";
import { barBeats, type TimeSignature } from "./time-signature";
import { MAX_PROJECT_BARS, type BarRange, type Beat, type Project, type Section } from "./types";

const EPSILON = 1e-6;

/**
 * The project with its bar lines redrawn. Music stays where it is in time, so
 * everything counted in bars is counted again: sections stay over their music, and
 * the project grows if it needs more bars to hold what it has.
 */
export function withTimeSignature(project: Project, timeSignature: TimeSignature): Project {
  const barLength = barBeats(timeSignature);
  const ratio = barBeats(project.timeSignature) / barLength;
  const lastBeat = lastMusicBeat(project);
  // Without music there is nothing to stay over, so an 8-bar section keeps its 8 bars.
  const sections = lastBeat === 0 ? project.sections : rebarSections(project.sections, ratio);
  const lengthBars = Math.min(
    MAX_PROJECT_BARS,
    Math.max(
      project.lengthBars,
      Math.ceil(lastBeat / barLength - EPSILON),
      ...sections.map(({ endBar }) => endBar),
    ),
  );
  const { barRange } = project.selection;
  return {
    ...project,
    timeSignature,
    lengthBars,
    sections,
    selection: {
      ...project.selection,
      barRange: barRange && coveringBars(barRange, ratio, lengthBars),
    },
  };
}

function lastMusicBeat(project: Project): Beat {
  const ends = [
    ...project.tracks.flatMap(({ clips }) =>
      clips.map(({ startBeat, durationBeats }) => startBeat + durationBeats),
    ),
    ...automationChannels(project).flatMap(({ automation }) =>
      automation.flatMap(({ points }) => points.map(({ beat }) => beat)),
    ),
  ];
  return Math.max(0, ...ends);
}

/** The new bars that hold all of the old ones. */
function coveringBars(range: BarRange, ratio: number, lengthBars: number): BarRange {
  const endBar = Math.min(lengthBars, Math.ceil(range.endBar * ratio - EPSILON));
  return { startBar: Math.min(endBar - 1, Math.floor(range.startBar * ratio + EPSILON)), endBar };
}

/** Move each section to the nearest bar lines, at least one bar long and never overlapping. */
function rebarSections(sections: readonly Section[], ratio: number): Section[] {
  const moved = new Map<string, Section>();
  let previousEnd = 0;
  for (const section of sections.toSorted((a, b) => a.startBar - b.startBar)) {
    const startBar = Math.max(previousEnd, Math.round(section.startBar * ratio));
    const endBar = Math.max(startBar + 1, Math.round(section.endBar * ratio));
    moved.set(section.id, { ...section, startBar, endBar });
    previousEnd = endBar;
  }
  return sections.map((section) => moved.get(section.id)!);
}
