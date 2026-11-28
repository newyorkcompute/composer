import type { Project } from "@/lib/project/types";
import { defaultInstrumentIdForTrackName } from "./instruments";
import { createDefaultTrackInserts } from "./track-inserts";
import { createDefaultTrackAutomation } from "./track-automation";
import { createDefaultTrackTakeFolders } from "./take-folders";

export function canonicalizeAudioClipForV4<
  T extends {
    sourceOffsetBeats?: number;
    gain?: number;
    fadeInBeats?: number;
    fadeOutBeats?: number;
    fadeInOffsetBeats?: number;
    fadeOutOffsetBeats?: number;
    fadeOutAnchorBeats?: number;
  },
>(clip: T): T & {
  sourceOffsetBeats: number;
  gain: number;
  fadeInBeats: number;
  fadeOutBeats: number;
  fadeInOffsetBeats: number;
  fadeOutOffsetBeats: number;
  fadeOutAnchorBeats: number;
} {
  return {
    ...clip,
    sourceOffsetBeats: clip.sourceOffsetBeats ?? 0,
    gain: clip.gain ?? 1,
    fadeInBeats: clip.fadeInBeats ?? 0,
    fadeOutBeats: clip.fadeOutBeats ?? 0,
    fadeInOffsetBeats: clip.fadeInOffsetBeats ?? 0,
    fadeOutOffsetBeats: clip.fadeOutOffsetBeats ?? 0,
    fadeOutAnchorBeats: clip.fadeOutAnchorBeats ?? 0,
  };
}

type LegacyProject = {
  tracks: Array<{
    kind: string;
    clips?: Array<{ sourceOffsetBeats?: number }>;
  }>;
} & Record<string, unknown>;

type V3Project = LegacyProject;

function migrateLegacyProjectToV3(project: LegacyProject): V3Project {
  return {
    ...project,
    tracks: project.tracks.map((track) => {
      if (track.kind !== "audio") return track;
      return {
        ...track,
        clips: (track.clips ?? []).map((clip) => ({
          ...clip,
          sourceOffsetBeats: 0,
        })),
      };
    }),
  };
}

function migrateProjectToV4(project: V3Project | LegacyProject): LegacyProject {
  return {
    ...project,
    tracks: project.tracks.map((track) => {
      if (track.kind !== "audio") return track;
      return {
        ...track,
        clips: (track.clips ?? []).map((clip) => canonicalizeAudioClipForV4(clip)),
      };
    }),
  };
}

function migrateProjectToV5(project: LegacyProject): LegacyProject {
  return {
    ...project,
    tracks: project.tracks.map((track) => {
      if (track.kind !== "midi") return track;
      return {
        ...track,
        instrumentId: defaultInstrumentIdForTrackName(
          (track as unknown as { name: string }).name,
        ),
      };
    }),
  };
}

function migrateProjectToV6(project: LegacyProject): LegacyProject {
  return {
    ...project,
    masterVolume: 1,
    tracks: project.tracks.map((track) => ({
      ...track,
      pan: 0,
    })),
  };
}

function migrateProjectToV7(project: LegacyProject): LegacyProject {
  return project;
}

function migrateProjectToV8(project: LegacyProject): LegacyProject {
  return project;
}

function migrateProjectToV9(project: LegacyProject): LegacyProject {
  return project;
}

function migrateProjectToV10(project: LegacyProject): LegacyProject {
  return {
    ...project,
    tracks: project.tracks.map((track) => ({
      ...track,
      inserts: createDefaultTrackInserts(),
    })),
  };
}

function migrateProjectToV11(project: LegacyProject): LegacyProject {
  return {
    ...project,
    tracks: project.tracks.map((track) => ({
      ...track,
      automation: createDefaultTrackAutomation(),
    })),
  };
}

function migrateProjectToV12(project: LegacyProject): Project {
  return {
    ...(project as unknown as Project),
    tracks: project.tracks.map((track) => ({
      ...track,
      takeFolders: createDefaultTrackTakeFolders(),
    })) as unknown as Project["tracks"],
  };
}

const STEP_MIGRATORS: Record<number, (project: LegacyProject) => LegacyProject | Project> = {
  4: migrateProjectToV4,
  5: migrateProjectToV5,
  6: migrateProjectToV6,
  7: migrateProjectToV7,
  8: migrateProjectToV8,
  9: migrateProjectToV9,
  10: migrateProjectToV10,
  11: migrateProjectToV11,
  12: migrateProjectToV12,
};

const CURRENT_PROJECT_FILE_VERSION = 12;

/**
 * Applies successive project migrations from a parsed legacy version through current.
 */
export function migrateProjectFromVersion(
  project: unknown,
  fromVersion: number,
): Project {
  let current: LegacyProject =
    fromVersion < 3
      ? migrateLegacyProjectToV3(project as LegacyProject)
      : (project as LegacyProject);
  let version = fromVersion < 3 ? 3 : fromVersion;

  while (version < CURRENT_PROJECT_FILE_VERSION) {
    version += 1;
    const step = STEP_MIGRATORS[version];
    if (!step) {
      throw new Error(`Missing project migration for version ${version}`);
    }
    current = step(current) as LegacyProject;
  }

  return current as unknown as Project;
}