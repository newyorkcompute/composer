import { insertBarsPieces } from "@composer/song/arrange-bars";
import {
  analyzeGridDurationDrift,
  buildAudioClipAlignment,
} from "@composer/song/audio-clip-alignment";
import {
  activeTakeFit,
  createClipId,
  createSectionId,
  DEFAULT_AUDIO_CLIP_FIELDS,
  followsTempo,
  isAudioClipLooping,
  sourceDurationForAudioClip,
  type AudioClip,
  type BarRange,
  type Project,
  type ProjectPatch,
} from "@composer/song";
import { MAX_CLIP_GAIN } from "@composer/song/clip-envelope";
import { barBeats } from "@composer/song/time-signature";
import {
  assembleClipGenerationMetadata,
  MUSIC_LENGTH_MS_GENERATION_MIN,
  type MusicGenerationSuccessMetadata,
} from "@composer/song/music-generation-provenance";
import type { JoinedExtension } from "./join-extension";

const EPSILON = 1e-6;

export type ExtensionPlace = "start" | "middle" | "end";

/** Where a new part meets the clip it belongs to. */
export interface ExtensionJoin {
  place: ExtensionPlace;
  /** The bar line where the song would open up for the new part. */
  bar: number;
  /** The same place in the clip's file, in its beats. */
  fileBeat: number;
  /** For an intro: how far into its first bar the clip starts. */
  leadBeats: number;
  /** For an ending: how many bars the clip can lose if its old ending gives way. */
  maxReplacedBars: number;
}

export function extensionJoin(
  project: Project,
  clip: AudioClip,
  place: ExtensionPlace,
  atBar?: number,
): ExtensionJoin | { error: string } {
  const barLength = barBeats(project.timeSignature);
  const barOf = (beat: number) => Math.floor(beat / barLength + EPSILON);
  const endBeat = clip.startBeat + clip.durationBeats;

  if (place === "start") {
    const bar = barOf(clip.startBeat);
    return {
      place,
      bar,
      fileBeat: clip.sourceOffsetBeats,
      leadBeats: Math.max(0, clip.startBeat - bar * barLength),
      maxReplacedBars: 0,
    };
  }

  if (place === "middle") {
    if (atBar === undefined) return { error: "Pass atBar, the bar the new part starts at." };
    const beat = atBar * barLength;
    if (Math.abs(beat - clip.startBeat) < EPSILON) return extensionJoin(project, clip, "start");
    if (Math.abs(beat - endBeat) < EPSILON) return extensionJoin(project, clip, "end");
    const firstPassEnd = clip.startBeat + sourceDurationForAudioClip(clip);
    if (beat < clip.startBeat || beat > firstPassEnd - EPSILON) {
      return {
        error: `Bar ${atBar + 1} is not inside that clip. If the clip loops, only its first pass can take a new part.`,
      };
    }
    return {
      place,
      bar: atBar,
      fileBeat: clip.sourceOffsetBeats + beat - clip.startBeat,
      leadBeats: 0,
      maxReplacedBars: 0,
    };
  }

  // A clip that stops partway through a bar gives that bar to the new part.
  const bar = barOf(endBeat);
  const playedBeats = bar * barLength - clip.startBeat;
  if (playedBeats < EPSILON) return { error: "That clip is shorter than a bar." };
  const loops = isAudioClipLooping(clip);
  const passBeats = sourceDurationForAudioClip(clip);
  const fullPasses = Math.ceil(playedBeats / passBeats - EPSILON) - 1;
  return {
    place,
    bar,
    fileBeat: clip.sourceOffsetBeats + playedBeats - (loops ? fullPasses * passBeats : 0),
    leadBeats: 0,
    maxReplacedBars: loops ? 0 : Math.max(0, Math.ceil(playedBeats / barLength - EPSILON) - 1),
  };
}

/** The empty bars the new part would take if nothing has to move. */
function freeBarsFor({ place, bar }: ExtensionJoin, bars: number): BarRange {
  return place === "start"
    ? { startBar: bar - bars, endBar: bar }
    : { startBar: bar, endBar: bar + bars };
}

/** Whether the new part fits beside the clip without moving the rest of the song. */
export function hasRoomFor(
  project: Project,
  clip: AudioClip,
  join: ExtensionJoin,
  bars: number,
): boolean {
  if (join.place === "middle") return false;
  const { startBar, endBar } = freeBarsFor(join, bars);
  if (startBar < 0) return false;
  const barLength = barBeats(project.timeSignature);
  const from = startBar * barLength;
  const to = join.place === "start" ? clip.startBeat : endBar * barLength;
  const track = project.tracks.find(({ id }) => id === clip.trackId);
  return !track?.clips.some(
    ({ id, startBeat, durationBeats }) =>
      id !== clip.id &&
      startBeat < to - EPSILON &&
      startBeat + durationBeats > from + EPSILON,
  );
}

/** Puts the new part beside its clip, and opens the song up for it if it does not fit. */
export function buildExtensionPatches({
  project,
  clip,
  join,
  joined,
  file,
  samplesPerBeat,
  prompt,
  sectionName,
}: {
  project: Project;
  clip: AudioClip;
  join: ExtensionJoin;
  joined: Omit<JoinedExtension, "channelData">;
  file: { assetPath: string; generationSuccess: MusicGenerationSuccessMetadata };
  /** Of the clip's file, which the new part shares its tempo with. */
  samplesPerBeat: number;
  prompt: string;
  sectionName?: string;
}): {
  patches: ProjectPatch[];
  clip: AudioClip;
  /** The new bars. */
  barRange: BarRange;
  movedLater: boolean;
} {
  const { bars, replacedBars } = joined;
  const barLength = barBeats(project.timeSignature);
  const movedLater = !hasRoomFor(project, clip, join, bars);
  const barRange = movedLater
    ? { startBar: join.bar, endBar: join.bar + bars }
    : freeBarsFor(join, bars);

  // The file can start a moment after the bar line that the new part belongs on.
  const missingBeats = Math.max(0, -joined.start) / samplesPerBeat;
  const startBeat = (barRange.startBar - replacedBars) * barLength + missingBeats;
  const durationBeats = joined.length / samplesPerBeat - missingBeats;
  const id = createClipId();
  const newClip: AudioClip = {
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    id,
    trackId: clip.trackId,
    name: sectionName ?? clip.name,
    startBeat,
    durationBeats,
    assetPath: file.assetPath,
    sourceOffsetBeats: Math.max(0, joined.start) / samplesPerBeat,
    gain: Math.min(MAX_CLIP_GAIN, clip.gain * activeTakeFit(clip).gain * joined.gain),
    // The song now starts or ends with the new part, so its fade goes there.
    ...(join.place === "start" && { fadeInBeats: clip.fadeInBeats }),
    ...(join.place === "end" && { fadeOutBeats: clip.fadeOutBeats }),
    locked: false,
    ...(clip.color && { color: clip.color }),
    ...(followsTempo(clip) && {
      alignment: buildAudioClipAlignment(
        "stretch",
        analyzeGridDurationDrift({
          sourceDurationBeats:
            clip.alignment?.mode === "stretch"
              ? durationBeats * clip.alignment.sourceSecondsPerBeat * (project.tempo / 60)
              : durationBeats,
          requestedDurationBeats: durationBeats,
          tempoBpm: project.tempo,
        }),
        project.tempo,
      ),
    }),
    generationMetadata: assembleClipGenerationMetadata({
      userPrompt: prompt,
      barRange,
      musicLengthMs: Math.max(
        MUSIC_LENGTH_MS_GENERATION_MIN,
        Math.round((durationBeats * 60_000) / project.tempo),
      ),
      success: file.generationSuccess,
      compositionPlan: file.generationSuccess.submittedCompositionPlan,
    }),
  };

  const patches: ProjectPatch[] = [];
  const kept = clipBesideNewPart(clip, join, startBeat - missingBeats - clip.startBeat);
  if (kept !== clip) {
    patches.push({
      type: "replaceAudioClip",
      trackId: clip.trackId,
      clipId: clip.id,
      clip: kept,
    });
  }
  patches.push(
    movedLater
      ? {
          type: "arrangeBars",
          pieces: insertBarsPieces(project, {
            atBar: join.bar,
            bars,
            splitsSection: sectionName !== undefined,
          }),
          idSeed: id,
        }
      : { type: "extendProject", lengthBars: barRange.endBar },
    { type: "addAudioClip", trackId: clip.trackId, clip: newClip },
  );
  if (sectionName) {
    patches.push({
      type: "addSection",
      section: { id: createSectionId(), name: sectionName, ...barRange },
    });
  }
  return { patches, clip: newClip, barRange, movedLater };
}

/** The old clip up to the new part, without a fade where the music now carries on. */
function clipBesideNewPart(
  clip: AudioClip,
  { place }: ExtensionJoin,
  beatsBeforeNewPart: number,
): AudioClip {
  if (place === "start") {
    return clip.fadeInBeats > 0
      ? { ...clip, fadeInBeats: 0, fadeInOffsetBeats: 0 }
      : clip;
  }
  if (place === "middle") return clip;
  const isTrimmed = beatsBeforeNewPart < clip.durationBeats - EPSILON;
  if (!isTrimmed && clip.fadeOutBeats === 0) return clip;
  const durationBeats = Math.min(clip.durationBeats, beatsBeforeNewPart);
  return {
    ...clip,
    durationBeats,
    loopLengthBeats:
      clip.loopLengthBeats !== undefined && clip.loopLengthBeats < durationBeats
        ? clip.loopLengthBeats
        : undefined,
    fadeOutBeats: 0,
    fadeOutOffsetBeats: 0,
    fadeOutAnchorBeats: 0,
  };
}
