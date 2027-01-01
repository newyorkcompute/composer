import { linearTrackVolumeToDb, TRACK_VOLUME_MAX_LINEAR } from "@composer/song/track-volume";
import {
  beatsToBars,
  groupChannel as deviceChannelOfGroup,
  masterChannel as deviceChannelOfMaster,
  type Project,
  type Sends,
  type SharedEffect,
  type TimeSignature,
  type Track,
  type TrackGroup,
} from "@composer/song";
import { automationLabel, isMixTarget, isVolumeTarget, parseInsertTarget, parseKnobTarget, parseRecipeTarget, type TrackAutomationTarget } from "@composer/song/automation-targets";
import {
  getAutomationLane,
  type TrackAutomation,
  type TrackAutomationLane,
} from "@composer/song/track-automation";
import { recipeKnobAt, recipeKnobValue } from "@composer/song/recipe-knobs";
import type { RecipeKnob } from "@composer/song/recipes";
import type { PluginInsert, PluginSound, RecipeInsert, StockInsert, TrackInsert, TrackInserts } from "@composer/song/track-inserts";

/** A track, a group, a shared effect or the whole mix, as the chat agent mixes it. */
export interface MixChannel {
  id: string;
  name: string;
  volume: number;
  maxVolume: number;
  inserts: TrackInserts;
  /** What plays the notes of a track, unless that is one of Composer's own instruments. */
  plugin?: PluginSound;
  automation: TrackAutomation;
  locked: boolean;
  /** Only tracks have one. */
  pan?: number;
  /** Only tracks and groups play into shared effects. */
  sends?: Sends;
  /** The whole mix has no mute. */
  mute?: boolean;
}

/** An effect's settings, and whether it is on, in the words mixTracks uses. */
type EffectSummary = (
  | Omit<StockInsert, "bypass">
  | Pick<PluginInsert, "id" | "type" | "name" | "sidechainTrackId">
  | (Pick<RecipeInsert, "id" | "type"> & { name: string; knobs: RecipeKnob[] })
) & {
  enabled: boolean;
};

/** The state of a plugin is long, and only the plugin understands it. */
function summarizeEffect(insert: TrackInsert): EffectSummary {
  if (insert.type === "plugin") {
    const { id, type, name, bypass, sidechainTrackId } = insert;
    return { id, type, name, enabled: !bypass, ...(sidechainTrackId && { sidechainTrackId }) };
  }
  if (insert.type === "recipe") {
    const { id, type, bypass, recipe } = insert;
    const knobs = recipe.knobs.map((knob) => ({ ...knob, value: recipeKnobValue(insert, knob) }));
    return { id, type, name: recipe.name, enabled: !bypass, knobs };
  }
  const { bypass, ...effect } = insert;
  return { ...effect, enabled: !bypass };
}

interface CurveSummary {
  /**
   * As automateTracks names it, such as "volume", "filter.highCutHz" or "knob". For a knob of a plugin, which
   * that can't change, the names of both, such as "Serum: Cutoff".
   */
  setting: string;
  effectId?: string;
  /** Of an effect that was built here. */
  knobId?: string;
  enabled: boolean;
  /** Bars count from 0, and values are in the units mixTracks uses. */
  points: { bar: number; value: number }[];
  /** How many points there are, when not all are listed. */
  pointCount?: number;
}

/** Enough for a curve that was drawn on purpose, and short beside a recorded one. */
const MAX_LISTED_POINTS = 32;

export interface ChannelMixSummary {
  volumeDb: number;
  pan?: number;
  /** In the order the sound runs through them. */
  effects: EffectSummary[];
  /** The curves that move a setting while they are on, in place of the fader or the effect's own value. */
  automation: CurveSummary[];
  /** How much goes into each shared effect, 0 to 1. */
  sends?: Sends;
}

export const trackChannel = (track: Track): MixChannel => ({
  ...track,
  maxVolume: TRACK_VOLUME_MAX_LINEAR,
  sends: track.sends ?? {},
});

export const groupChannel = (group: TrackGroup): MixChannel => ({
  ...deviceChannelOfGroup(group),
  maxVolume: TRACK_VOLUME_MAX_LINEAR,
  sends: group.sends ?? {},
});

export const effectChannel = (effect: SharedEffect): MixChannel => ({
  ...effect,
  maxVolume: TRACK_VOLUME_MAX_LINEAR,
  automation: [],
  locked: false,
});

export const masterChannel = (project: Project): MixChannel => ({
  ...deviceChannelOfMaster(project),
  maxVolume: 1,
});

export function findMixChannel(project: Project, channelId: string): MixChannel | undefined {
  return [
    ...project.tracks.map(trackChannel),
    ...project.groups.map(groupChannel),
    ...project.sharedEffects.map(effectChannel),
    masterChannel(project),
  ].find(({ id }) => id === channelId);
}

export function isAutomated(
  { automation }: Pick<MixChannel, "automation">,
  target: TrackAutomationTarget,
): boolean {
  const lane = getAutomationLane(automation, target);
  return Boolean(lane?.enabled && lane.points.length > 0);
}

const roundTo = (value: number, digits: number) => Number(value.toFixed(digits));

/** Close to what it is, and never past an end of the knob, so that the chat can send it back. */
const knobValueAt = (knob: RecipeKnob, position: number) =>
  Math.min(knob.max, Math.max(knob.min, Number(recipeKnobAt(knob, position).toPrecision(5))));

const volumeInDb = (volume: number) => roundTo(linearTrackVolumeToDb(volume), 1);

function curveSetting(channel: MixChannel, target: TrackAutomationTarget): Pick<CurveSummary, "setting" | "effectId" | "knobId"> {
  const insert = parseInsertTarget(target);
  if (insert) return { setting: `${insert.type}.${insert.param.name}`, effectId: insert.insertId };
  if (isMixTarget(target)) return { setting: isVolumeTarget(target) ? "volume" : "pan" };
  const built = parseRecipeTarget(target);
  if (built) return { setting: "knob", effectId: built.insertId, knobId: built.knobId };
  const insertId = parseKnobTarget(target)?.insertId;
  return { setting: automationLabel(channel, target), ...(insertId && { effectId: insertId }) };
}

function findBuiltKnob({ inserts }: MixChannel, target: TrackAutomationTarget): RecipeKnob | undefined {
  const built = parseRecipeTarget(target);
  const insert = inserts.find(({ id }) => id === built?.insertId);
  return insert?.type === "recipe" ? insert.recipe.knobs.find(({ id }) => id === built?.knobId) : undefined;
}

function summarizeCurve(
  channel: MixChannel,
  { target, enabled, points }: TrackAutomationLane,
  timeSignature: TimeSignature,
): CurveSummary {
  const isVolume = isVolumeTarget(target);
  const knob = findBuiltKnob(channel, target);
  return {
    ...curveSetting(channel, target),
    enabled,
    points: points.slice(0, MAX_LISTED_POINTS).map(({ beat, value }) => ({
      bar: roundTo(beatsToBars(beat, timeSignature), 3),
      value: isVolume ? volumeInDb(value) : knob ? knobValueAt(knob, value) : roundTo(value, 3),
    })),
    ...(points.length > MAX_LISTED_POINTS && { pointCount: points.length }),
  };
}

/** The mix of a channel in the units the chat agent uses. */
export function summarizeMix(channel: MixChannel, timeSignature: TimeSignature): ChannelMixSummary {
  return {
    volumeDb: volumeInDb(channel.volume),
    ...(channel.pan !== undefined && { pan: channel.pan }),
    effects: channel.inserts.map(summarizeEffect),
    automation: channel.automation
      .filter(({ points }) => points.length > 0)
      .map((lane) => summarizeCurve(channel, lane, timeSignature)),
    ...(channel.sends && { sends: channel.sends }),
  };
}
