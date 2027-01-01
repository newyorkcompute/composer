import { isSpliceAsset } from "@composer/desktop/shared/splice";
import { MAX_IMPORT_FILE_BYTES } from "@composer/desktop/shared/import-limits";
import {
  clipSpan,
  createClipId,
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  inOrder,
  type AudioClip,
  type AudioTrack,
  type Beat,
  type Project,
  type Track,
} from "@composer/song";
import { alignAtNaturalSpeed } from "@composer/song/audio-clip-alignment";
import { MAX_CLIP_GAIN } from "@composer/song/clip-envelope";
import { withoutMixAutomation } from "@composer/song/bounced-track";
import { endAtLastClip } from "@composer/song/song-end";
import { barBeats } from "@composer/song/time-signature";
import { playedClips } from "@composer/song/take-pieces";
import { trackSampleAssetPaths } from "@composer/song/track-samples";
import { audioEngine } from "@/lib/audio/audio-engine";
import { encodeWavFromChannels } from "@/lib/audio/encode-wav";
import { decodeChannels } from "@/lib/music/decode-asset-channels";

/** The rate of exports, so that a song made of rendered clips is not resampled again. */
const RENDER_SAMPLE_RATE = 44_100;
/** Long enough for notes to fade after the last clip. Devices that ring on get their own time. */
const RELEASE_SECONDS = 4;
/** About -70 dB. */
const INAUDIBLE = 0.0003;
/** Takes back the 3 dB that a centered track loses, which the clip loses again on its track. */
const UNPANNED = { volume: Math.SQRT2, pan: 0 };

/** Says for the user why nothing was rendered. */
export class RenderToClipError extends Error {}

/** A clip whose file is staged. Its track is up to the caller. */
export type RenderedClip = Omit<AudioClip, "trackId">;

interface RenderRequest {
  project: Project;
  track: Track;
  name: string;
  projectGeneration: number;
}

/** The track's own sound from beat 0, before its fader, pan and their automation. Goes above full scale. */
async function renderTrack(project: Project, track: Track): Promise<Float32Array[]> {
  const [stem] = await audioEngine.exportStems(
    {
      ...project,
      tracks: project.tracks.map((other) =>
        other.id === track.id ? { ...withoutMixAutomation(track), ...UNPANNED } : other,
      ),
    },
    { sampleRate: RENDER_SAMPLE_RATE, stemFormat: "float32", stemTrackId: track.id },
  );
  if (!stem) throw new RenderToClipError("There is nothing to hear in it");
  if (stem.missingAssets.length > 0) {
    throw new RenderToClipError("Some of its audio files are missing");
  }
  if (stem.effectWarnings.length > 0) {
    throw new RenderToClipError("One of its devices couldn’t be started");
  }
  return decodeChannels(stem.wav.buffer as ArrayBuffer, RENDER_SAMPLE_RATE);
}

function audibleFrames(channels: readonly Float32Array[]): number {
  return Math.max(
    ...channels.map((channel) => channel.findLastIndex((sample) => Math.abs(sample) > INAUDIBLE) + 1),
  );
}

function peakOf(channels: readonly Float32Array[]): number {
  return channels.reduce(
    (peak, channel) => channel.reduce((highest, sample) => Math.max(highest, Math.abs(sample)), peak),
    0,
  );
}

/** Saves a stretch of audio in the project as a clip that sounds just like it. */
async function saveAsClip(
  { project, track, name, projectGeneration }: RenderRequest,
  channels: readonly Float32Array[],
  startBeat: Beat,
  durationBeats: Beat,
): Promise<RenderedClip> {
  // Files hold nothing above full scale, so the clip's volume makes up for it.
  const gain = Math.max(1, peakOf(channels));
  if (gain > MAX_CLIP_GAIN) {
    throw new RenderToClipError("It is too loud for one clip. Turn down a clip or device first");
  }
  const wav = encodeWavFromChannels({
    sampleRate: RENDER_SAMPLE_RATE,
    numberOfChannels: channels.length,
    channelData: channels.map((channel) =>
      gain > 1 ? channel.map((sample) => sample / gain) : channel,
    ),
  });
  if (wav.byteLength > MAX_IMPORT_FILE_BYTES) {
    throw new RenderToClipError("It is longer than the six minutes that fit in one clip");
  }
  const sources =
    track.kind === "audio"
      ? playedClips(track.clips).map(({ assetPath }) => assetPath)
      : trackSampleAssetPaths(track);
  const { assetPath } = await window.composer.files.importAudioData("rendered.wav", wav, {
    projectGeneration,
    madeFrom: sources.find(isSpliceAsset),
  });
  return {
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    id: createClipId(),
    name,
    startBeat,
    durationBeats,
    assetPath,
    gain,
    locked: false,
    alignment: alignAtNaturalSpeed(
      "stretch",
      channels[0]!.length / RENDER_SAMPLE_RATE,
      project.tempo,
    ),
  };
}

const framesAt = (beat: Beat, { tempo }: Project) =>
  Math.round(((beat * 60) / tempo) * RENDER_SAMPLE_RATE);

/** Renders audio clips of one track, with their own edits but none of the track's, into one clip. */
export async function renderJoinedClip(
  project: Project,
  track: Track,
  clips: readonly AudioClip[],
  projectGeneration: number,
): Promise<RenderedClip> {
  const { startBeat, endBeat } = clipSpan(clips);
  const first = inOrder(clips)[0]!;
  const plain: AudioTrack = { ...createEmptyAudioTrack(track.name), clips };
  const channels = await renderTrack(endAtLastClip({ ...project, tracks: [plain] }), plain);
  const clip = await saveAsClip(
    { project, track: plain, name: first.name, projectGeneration },
    channels.map((channel) =>
      channel.subarray(framesAt(startBeat, project), framesAt(endBeat, project)),
    ),
    startBeat,
    endBeat - startBeat,
  );
  return { ...clip, color: first.color };
}

/** Renders a whole track with its instrument and devices, until its sound has faded. */
export async function renderBouncedClip(
  project: Project,
  track: Track,
  projectGeneration: number,
): Promise<RenderedClip> {
  const { startBeat, endBeat } = clipSpan(track.clips);
  const secondsPerBar = (barBeats(project.timeSignature) * 60) / project.tempo;
  const { lengthBars } = endAtLastClip({ ...project, tracks: [track] });
  const channels = await renderTrack(
    { ...project, lengthBars: lengthBars + Math.ceil(RELEASE_SECONDS / secondsPerBar) },
    track,
  );
  const startFrame = framesAt(startBeat, project);
  const endFrame = Math.max(framesAt(endBeat, project), audibleFrames(channels));
  const sound = channels.map((channel) => channel.subarray(startFrame, endFrame));
  const soundBeats = (sound[0]!.length / RENDER_SAMPLE_RATE) * (project.tempo / 60);
  return saveAsClip(
    { project, track, name: track.name, projectGeneration },
    sound,
    startBeat,
    // Up to the end of the last clip, frames round to a hair less.
    Math.max(endBeat - startBeat, soundBeats),
  );
}
