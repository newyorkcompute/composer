import { barBeats, timeSignatureLabel } from "./time-signature";
import { formatPan } from "./format-pan";
import { formatTrackVolumeDb, linearTrackVolumeToDb } from "./track-volume";
import { scaleLabel } from "./scale-labels";
import { automationLabel, hasAutomationTarget } from "./automation-targets";
import { formatBars } from "./format-bars";
import { masterChannel } from "./device-channel";
import { formatRecipeKnob, recipeKnobValue } from "./recipe-knobs";
import { formatTrackInsertParamValue } from "./track-insert-format";
import {
  TRACK_INSERT_PARAM_SPECS,
  createTrackInsert,
  insertLabel,
  sidechainTrackIdOf,
  type TrackInsert,
  type TrackInsertParamSpec,
  type TrackInserts,
} from "./track-inserts";
import { heardTakeNumbers } from "./take-parts";
import { activeMidiTakeNumber } from "./midi-clip-takes";
import { isSameData } from "./same-data";
import { trackInstrumentName } from "./track-samples";
import type {
  AudioClip,
  MidiClip,
  Project,
  Sends,
  Section,
  Track,
  TrackAutomation,
} from "./types";

type Clip = AudioClip | MidiClip;

/** Whatever has a fader. Only some have the optional parts. */
interface Channel {
  id: string;
  name: string;
  volume: number;
  inserts: TrackInserts;
  mute?: boolean;
  solo?: boolean;
  pan?: number;
  sends?: Sends;
  automation?: TrackAutomation;
}

const quote = (name: string) => `“${name}”`;

const fromTo = (before: string, after: string) => `${before} → ${after}`;

/** A line for every item that came, went or changed, found by id. */
function compareById<T extends { id: string }>(
  before: readonly T[],
  after: readonly T[],
  describe: {
    added: (item: T) => string[];
    removed: (item: T) => string[];
    changed: (before: T, after: T) => string[];
  },
): string[] {
  if (before === after) return [];
  const old = new Map(before.map((item) => [item.id, item]));
  const kept = new Set(after.map(({ id }) => id));
  return [
    ...after.flatMap((item) => {
      const previous = old.get(item.id);
      if (!previous) return describe.added(item);
      return previous === item ? [] : describe.changed(previous, item);
    }),
    ...before.filter(({ id }) => !kept.has(id)).flatMap(describe.removed),
  ];
}

const insertParamValues = (insert: TrackInsert) => {
  if (insert.type === "plugin") return [];
  if (insert.type === "recipe") {
    return insert.recipe.knobs.map((knob) => ({
      label: `${insertLabel(insert)} ${knob.name.toLowerCase()}`,
      value: formatRecipeKnob(knob, recipeKnobValue(insert, knob)),
    }));
  }
  const specs: readonly TrackInsertParamSpec[] = TRACK_INSERT_PARAM_SPECS[insert.type];
  const values = insert as unknown as Record<string, number>;
  return specs.map((spec) => ({
    label: `${insertLabel(insert)} ${spec.label.toLowerCase()}`,
    value: formatTrackInsertParamValue(spec, values[spec.name]),
  }));
};

function asItStarts(insert: TrackInsert): TrackInsert {
  if (insert.type === "plugin") return insert;
  return insert.type === "recipe" ? { ...insert, values: {} } : createTrackInsert(insert.type);
}

/** The settings that were moved away from where a new device starts. */
function addedInsertLines(insert: TrackInsert): string[] {
  const defaults = insertParamValues(asItStarts(insert));
  return [
    `added ${insertLabel(insert)}`,
    ...insertParamValues(insert).flatMap(({ label, value }, index) =>
      value === defaults[index].value ? [] : [`${label} ${value}`],
    ),
  ];
}

function sidechainChange(before: TrackInsert | null, after: TrackInsert, trackNames: Map<string, string>): string[] {
  const [from, toId] = [before, after].map((insert) => {
    const id = (insert && sidechainTrackIdOf(insert)) ?? "";
    return trackNames.has(id) ? id : "";
  });
  if (from === toId) return [];
  const to = trackNames.get(toId!);
  return [`${insertLabel(after)} ${to ? `now listens to ${to}` : "no longer listens to another track"}`];
}

/** Another version of a described effect can have other knobs, so they say nothing to each other. */
const isNewVersion = (before: TrackInsert, after: TrackInsert) =>
  before.type === "recipe" && after.type === "recipe" && !isSameData(before.recipe, after.recipe);

function insertChanges(before: TrackInsert, after: TrackInsert): string[] {
  const switched =
    before.bypass === after.bypass ? [] : [`${insertLabel(after)} ${after.bypass ? "off" : "on"}`];
  if (isNewVersion(before, after)) {
    const isRenamed = insertLabel(before) !== insertLabel(after);
    return [
      `${insertLabel(before)} ${isRenamed ? `is now ${insertLabel(after)}` : "works differently now"}`,
      ...switched,
    ];
  }
  const old = insertParamValues(before);
  return [
    ...switched,
    ...insertParamValues(after).flatMap(({ label, value }, index) =>
      value === old[index].value ? [] : [`${label} ${fromTo(old[index].value, value)}`],
    ),
    ...(after.type === "plugin" && before.type === "plugin" && before.state !== after.state
      ? [`${insertLabel(after)} settings changed`]
      : []),
  ];
}

/** Says nothing while kept devices stay in order and new ones go last. */
function insertOrderChange(before: TrackInserts, after: TrackInserts): string[] {
  const has = (inserts: TrackInserts, id: string) => inserts.some((insert) => insert.id === id);
  const expected = [
    ...before.filter(({ id }) => has(after, id)),
    ...after.filter(({ id }) => !has(before, id)),
  ];
  return after.every(({ id }, index) => id === expected[index].id)
    ? []
    : [`effects now run ${after.map(insertLabel).join(" → ")}`];
}

function automationChanges(from: Channel, to: Channel): string[] {
  const [before = [], after = []]: (TrackAutomation | undefined)[] = [from.automation, to.automation];
  const targets = new Set([...before, ...after].map(({ target }) => target));
  return [...targets].flatMap((target) => {
    const isTarget = (lane: TrackAutomation[number]) => lane.target === target;
    return isSameData(before.find(isTarget), after.find(isTarget))
      ? []
      : [`${automationLabel(hasAutomationTarget(to, target) ? to : from, target)} automation changed`];
  });
}

function channelChanges(
  before: Channel,
  after: Channel,
  effectNames: Map<string, string>,
  trackNames: Map<string, string>,
) {
  const volumes = [before, after].map(({ volume }) =>
    formatTrackVolumeDb(linearTrackVolumeToDb(volume)),
  );
  const pans = [before, after].map(({ pan = 0 }) => formatPan(pan));
  const sendIds = Object.keys({ ...before.sends, ...after.sends });
  const lines = [
    ...(before.name === after.name ? [] : [`renamed from ${quote(before.name)}`]),
    ...(volumes[0] === volumes[1] ? [] : [`volume ${fromTo(volumes[0], volumes[1])}`]),
    ...(pans[0] === pans[1] ? [] : [`pan ${fromTo(pans[0], pans[1])}`]),
    ...(before.mute === after.mute ? [] : [after.mute ? "muted" : "unmuted"]),
    ...(before.solo === after.solo ? [] : [after.solo ? "soloed" : "solo off"]),
    ...compareById(before.inserts, after.inserts, {
      added: (insert) => [...addedInsertLines(insert), ...sidechainChange(null, insert, trackNames)],
      removed: (insert) => [`removed ${insertLabel(insert)}`],
      changed: (from, to) => [...insertChanges(from, to), ...sidechainChange(from, to, trackNames)],
    }),
    ...insertOrderChange(before.inserts, after.inserts),
    ...sendIds.flatMap((id) => {
      const [from, to] = [before, after].map(({ sends }) =>
        formatTrackInsertParamValue({ unit: "%", min: 0 }, sends?.[id] ?? 0),
      );
      const name = effectNames.get(id);
      return !name || from === to ? [] : [`${name} send ${fromTo(from, to)}`];
    }),
    ...automationChanges(before, after),
  ];
  return lines.map((line) => `${after.name}: ${line}`);
}

const namesById = (items: readonly { id: string; name: string }[]) =>
  new Map(items.map(({ id, name }) => [id, name]));

function groupChange(before: Track, after: Track, groupNames: Map<string, string>): string[] {
  if (before.groupId === after.groupId) return [];
  const name = groupNames.get(after.groupId ?? "");
  return [`${after.name}: ${name ? `now in group ${quote(name)}` : "no longer in a group"}`];
}

function instrumentChange(before: Track, after: Track): string[] {
  const [from, to] = [before, after].map((track) =>
    track.kind === "midi" ? trackInstrumentName(track) : "",
  );
  if (from !== to) return [`${after.name}: instrument ${fromTo(from, to)}`];
  const [set, reset] = [before, after].map((track) =>
    track.kind === "midi" ? [track.plugin?.state, track.samples] : undefined,
  );
  return isSameData(set, reset) ? [] : [`${after.name}: ${to} settings changed`];
}

const clipsOf = ({ tracks }: Project): Clip[] => tracks.flatMap((track) => [...track.clips]);

function clipBars({ startBeat, durationBeats }: Clip, { timeSignature }: Project): string {
  return formatBars({
    startBar: Math.floor(startBeat / barBeats(timeSignature)),
    endBar: Math.ceil((startBeat + durationBeats) / barBeats(timeSignature)),
  });
}

const heardTakes = (clip: Clip) =>
  "notes" in clip ? [activeMidiTakeNumber(clip)] : heardTakeNumbers(clip);

function takeChange(before: Clip, after: Clip): string[] {
  const [from, to] = [heardTakes(before), heardTakes(after)];
  if (from.length === 1 && to.length === 1) {
    return from[0] === to[0] ? [] : [`take ${fromTo(String(from[0]), String(to[0]))}`];
  }
  if ("notes" in before || "notes" in after) return [];
  if (isSameData(from, to) && isSameData(before.takeParts, after.takeParts)) return [];
  return [to.length === 1 ? `all of take ${to[0]}` : `parts of takes ${to.join(", ")}`];
}

function noteChange(before: Clip, after: Clip): string[] {
  if (!("notes" in before && "notes" in after) || isSameData(before.notes, after.notes)) return [];
  const [from, to] = [before.notes.length, after.notes.length];
  return [from === to ? "notes edited" : `notes ${fromTo(String(from), String(to))}`];
}

function soundChanges(before: Clip, after: Clip): string[] {
  if ("notes" in before || "notes" in after) return [];
  const volumes = [before, after].map(({ gain }) =>
    formatTrackVolumeDb(linearTrackVolumeToDb(gain)),
  );
  const pitches = [before, after].map(
    ({ pitchSemitones = 0 }) => `${pitchSemitones > 0 ? "+" : ""}${pitchSemitones} st`,
  );
  const isReversed = after.reversedFromBeats !== undefined;
  const fades = (["fadeInBeats", "fadeOutBeats"] as const).map((fade) =>
    [before, after].map((clip) => String(Number((clip[fade] ?? 0).toFixed(2)))),
  );
  return [
    ...(volumes[0] === volumes[1] ? [] : [`volume ${fromTo(volumes[0], volumes[1])}`]),
    ...(pitches[0] === pitches[1] ? [] : [`pitch ${fromTo(pitches[0], pitches[1])}`]),
    ...((before.reversedFromBeats !== undefined) === isReversed
      ? []
      : [isReversed ? "reversed" : "no longer reversed"]),
    ...fades.flatMap(([from, to], index) =>
      from === to ? [] : [`${index === 0 ? "fade-in" : "fade-out"} ${fromTo(from, to)} beats`],
    ),
    ...(isSameData(before.sampleProfile, after.sampleProfile) ? [] : ["sample details updated"]),
  ];
}

function clipChanges(before: Clip, after: Clip, was: Project, now: Project): string[] {
  const bars = [clipBars(before, was), clipBars(after, now)];
  const hasMoved =
    before.startBeat !== after.startBeat || before.durationBeats !== after.durationBeats;
  const lines = [
    ...(before.name === after.name ? [] : [`renamed from ${quote(before.name)}`]),
    ...(before.trackId === after.trackId
      ? []
      : [`moved to ${namesById(now.tracks).get(after.trackId)}`]),
    ...(hasMoved
      ? [bars[0] === bars[1] ? `moved within ${bars[1]}` : fromTo(bars[0], bars[1])]
      : []),
    ...takeChange(before, after),
    ...noteChange(before, after),
    ...soundChanges(before, after),
  ];
  if (lines.length === 0 && !isSameData(before, after)) lines.push("edited");
  return lines.map((line) => `${quote(after.name)}: ${line}`);
}

function sectionChanges(before: Section, after: Section): string[] {
  const bars = [formatBars(before), formatBars(after)];
  return [
    ...(before.name === after.name ? [] : [`renamed from ${quote(before.name)}`]),
    ...(bars[0] === bars[1] ? [] : [fromTo(bars[0], bars[1])]),
  ].map((line) => `Section ${quote(after.name)}: ${line}`);
}

function songChanges(before: Project, after: Project): string[] {
  const meters = [before, after].map(({ timeSignature }) => timeSignatureLabel(timeSignature));
  const keys = [before, after].map(({ key, scale }) => `${key} ${scaleLabel(scale)}`);
  return [
    ...(before.tempo === after.tempo
      ? []
      : [`Tempo ${fromTo(String(before.tempo), String(after.tempo))} BPM`]),
    ...(meters[0] === meters[1] ? [] : [`Time signature ${fromTo(meters[0], meters[1])}`]),
    ...(keys[0] === keys[1] ? [] : [`Key ${fromTo(keys[0], keys[1])}`]),
    ...(before.lengthBars === after.lengthBars
      ? []
      : [`Song length ${fromTo(String(before.lengthBars), String(after.lengthBars))} bars`]),
  ];
}

/** What differs between two versions of a song, one line each, in the user's words. */
export function describeProjectChanges(before: Project, after: Project): string[] {
  const effectNames = namesById(after.sharedEffects);
  const groupNames = namesById(after.groups);
  const trackNames = namesById(after.tracks);
  const compareChannels = (from: Channel, to: Channel) =>
    channelChanges(from, to, effectNames, trackNames);
  return [
    ...songChanges(before, after),
    ...compareById(before.sections, after.sections, {
      added: (section) => [`Added section ${quote(section.name)}, ${formatBars(section)}`],
      removed: ({ name }) => [`Removed section ${quote(name)}`],
      changed: sectionChanges,
    }),
    ...compareById(before.groups, after.groups, {
      added: ({ name }) => [`New group ${quote(name)}`],
      removed: ({ name }) => [`Removed group ${quote(name)}`],
      changed: compareChannels,
    }),
    ...compareById(before.sharedEffects, after.sharedEffects, {
      added: ({ name }) => [`New shared effect ${quote(name)}`],
      removed: ({ name }) => [`Removed shared effect ${quote(name)}`],
      changed: compareChannels,
    }),
    ...compareById(before.tracks, after.tracks, {
      added: ({ name }) => [`New track ${quote(name)}`],
      removed: ({ name }) => [`Removed track ${quote(name)}`],
      changed: (from, to) => [
        ...compareChannels(from, to),
        ...instrumentChange(from, to),
        ...groupChange(from, to, groupNames),
      ],
    }),
    ...compareChannels(masterChannel(before), masterChannel(after)),
    ...compareById(clipsOf(before), clipsOf(after), {
      added: (clip) => [
        `Added ${quote(clip.name)} to ${trackNames.get(clip.trackId)}, ${clipBars(clip, after)}`,
      ],
      removed: ({ name }) => [`Removed ${quote(name)}`],
      changed: (from, to) => clipChanges(from, to, before, after),
    }),
  ];
}
