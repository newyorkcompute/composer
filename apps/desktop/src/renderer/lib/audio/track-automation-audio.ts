import {
  secondsBetweenBeats,
  type TempoMap,
} from "@composer/desktop/shared/tempo-meter-map";
import type { Track } from "@/lib/project/types";
import type { BounceTrackChannel } from "./bounce-schedule";
import {
  buildTrackAutomationSchedule,
  getAutomationLane,
  type TrackAutomationLane,
  type TrackAutomationSchedule,
} from "@composer/desktop/shared/track-automation";

export type AutomationParamKind = "volume" | "pan";

export type AppliedAutomationEvent = {
  kind: AutomationParamKind;
  method: "cancelScheduledValues" | "setValueAtTime" | "linearRampToValueAtTime";
  time: number;
  value: number;
};

export type NormalizedAutomationEvent = {
  kind: AutomationParamKind;
  method: "setValueAtTime" | "linearRampToValueAtTime";
  timeSeconds: number;
  value: number;
};

/** Minimal AudioParam surface used by Tone nodes. */
export type ToneLikeParam = {
  cancelScheduledValues(time: number): void;
  setValueAtTime(value: number, time: number): void;
  linearRampToValueAtTime(value: number, time: number): void;
  value: number;
};

export function resolveVolumeAutomationLane(track: Track): TrackAutomationLane | undefined {
  return getAutomationLane(track.automation, "track.volume");
}

export function resolvePanAutomationLane(track: Track): TrackAutomationLane | undefined {
  return getAutomationLane(track.automation, "track.pan");
}

function pushEvent(
  captured: AppliedAutomationEvent[],
  event: AppliedAutomationEvent,
): void {
  captured.push(event);
}

export function applyAutomationScheduleToParam(input: {
  param: ToneLikeParam;
  schedule: TrackAutomationSchedule;
  audioStartTime: number;
  kind: AutomationParamKind;
  events?: AppliedAutomationEvent[];
}): AppliedAutomationEvent[] {
  const captured = input.events ?? [];
  const { param, schedule, audioStartTime, kind } = input;

  param.cancelScheduledValues(audioStartTime);
  pushEvent(captured, {
    kind,
    method: "cancelScheduledValues",
    time: audioStartTime,
    value: schedule.initial.value,
  });

  param.setValueAtTime(schedule.initial.value, audioStartTime);
  pushEvent(captured, {
    kind,
    method: "setValueAtTime",
    time: audioStartTime,
    value: schedule.initial.value,
  });

  for (const knot of schedule.points) {
    const time = audioStartTime + knot.timeSeconds;
    if (knot.method === "linear") {
      param.linearRampToValueAtTime(knot.value, time);
      pushEvent(captured, {
        kind,
        method: "linearRampToValueAtTime",
        time,
        value: knot.value,
      });
    } else {
      param.setValueAtTime(knot.value, time);
      pushEvent(captured, {
        kind,
        method: "setValueAtTime",
        time,
        value: knot.value,
      });
    }
  }

  return captured;
}

export function applyTrackAutomationSchedule(input: {
  volumeParam: ToneLikeParam;
  panParam: ToneLikeParam;
  track: Pick<Track, "volume" | "pan" | "automation">;
  windowStartBeat: number;
  windowEndBeat: number;
  secondsPerBeat: number;
  secondsBetweenBeats?: (fromBeat: number, toBeat: number) => number;
  audioStartTime: number;
  events?: AppliedAutomationEvent[];
}): AppliedAutomationEvent[] {
  const captured = input.events ?? [];
  const track = input.track as Track;
  const shared = {
    windowStartBeat: input.windowStartBeat,
    windowEndBeat: input.windowEndBeat,
    secondsPerBeat: input.secondsPerBeat,
    secondsBetweenBeats: input.secondsBetweenBeats,
    audioStartTime: input.audioStartTime,
    events: captured,
  };

  applyAutomationScheduleToParam({
    param: input.volumeParam,
    schedule: buildTrackAutomationSchedule({
      lane: resolveVolumeAutomationLane(track),
      baseValue: track.volume,
      ...shared,
    }),
    kind: "volume",
    ...shared,
  });
  applyAutomationScheduleToParam({
    param: input.panParam,
    schedule: buildTrackAutomationSchedule({
      lane: resolvePanAutomationLane(track),
      baseValue: track.pan,
      ...shared,
    }),
    kind: "pan",
    ...shared,
  });

  return captured;
}

export function restoreTrackAutomationStaticBase(input: {
  volumeParam: ToneLikeParam;
  panParam: ToneLikeParam;
  track: Pick<Track, "volume" | "pan">;
  audioTime: number;
}): void {
  input.volumeParam.cancelScheduledValues(input.audioTime);
  input.volumeParam.setValueAtTime(input.track.volume, input.audioTime);
  input.volumeParam.value = input.track.volume;

  input.panParam.cancelScheduledValues(input.audioTime);
  input.panParam.setValueAtTime(input.track.pan, input.audioTime);
  input.panParam.value = input.track.pan;
}

export function cancelTrackAutomationSchedule(input: {
  volumeParam: ToneLikeParam;
  panParam: ToneLikeParam;
  track: Pick<Track, "volume" | "pan">;
  audioTime: number;
}): void {
  restoreTrackAutomationStaticBase(input);
}

export function normalizeAutomationEvents(
  events: readonly AppliedAutomationEvent[],
  audioStartTime: number,
): NormalizedAutomationEvent[] {
  return events
    .filter(
      (event): event is AppliedAutomationEvent & {
        method: "setValueAtTime" | "linearRampToValueAtTime";
      } => event.method !== "cancelScheduledValues",
    )
    .map((event) => ({
      kind: event.kind,
      method: event.method,
      timeSeconds: event.time - audioStartTime,
      value: event.value,
    }))
    .sort((left, right) => {
      const kindOrder = left.kind.localeCompare(right.kind);
      if (kindOrder !== 0) return kindOrder;
      return left.timeSeconds - right.timeSeconds;
    });
}

export function createTrackAutomationCaptureParams(): {
  volumeParam: ToneLikeParam;
  panParam: ToneLikeParam;
  events: AppliedAutomationEvent[];
} {
  const events: AppliedAutomationEvent[] = [];
  const createParam = (initial: number): ToneLikeParam => ({
    value: initial,
    cancelScheduledValues(_time: number) {},
    setValueAtTime(value: number, _time: number) {
      this.value = value;
    },
    linearRampToValueAtTime(_value: number, _time: number) {},
  });
  return {
    volumeParam: createParam(1),
    panParam: createParam(0),
    events,
  };
}

export function captureLiveTrackAutomationEvents(input: {
  track: Pick<Track, "volume" | "pan" | "automation">;
  windowStartBeat: number;
  windowEndBeat: number;
  secondsPerBeat: number;
  secondsBetweenBeats?: (fromBeat: number, toBeat: number) => number;
  audioStartTime: number;
}): AppliedAutomationEvent[] {
  const capture = createTrackAutomationCaptureParams();
  applyTrackAutomationSchedule({
    volumeParam: capture.volumeParam,
    panParam: capture.panParam,
    track: input.track,
    windowStartBeat: input.windowStartBeat,
    windowEndBeat: input.windowEndBeat,
    secondsPerBeat: input.secondsPerBeat,
    secondsBetweenBeats: input.secondsBetweenBeats,
    audioStartTime: input.audioStartTime,
    events: capture.events,
  });
  return capture.events;
}

export function captureBounceTrackAutomationEvents(input: {
  channel: Pick<BounceTrackChannel, "volume" | "pan" | "automation">;
  projectEndBeat: number;
  secondsPerBeat: number;
  tempoMap?: TempoMap;
}): AppliedAutomationEvent[] {
  const secondsBetweenBeatsFn = input.tempoMap
    ? (fromBeat: number, toBeat: number) =>
        secondsBetweenBeats(input.tempoMap!, fromBeat, toBeat)
    : undefined;
  return captureLiveTrackAutomationEvents({
    track: input.channel,
    windowStartBeat: 0,
    windowEndBeat: input.projectEndBeat,
    secondsPerBeat: input.secondsPerBeat,
    secondsBetweenBeats: secondsBetweenBeatsFn,
    audioStartTime: 0,
  });
}

/** Evaluate captured AudioParam automation at an absolute audio time. */
export function evaluateCapturedAutomationAtTime(
  events: readonly AppliedAutomationEvent[],
  kind: AutomationParamKind,
  time: number,
  fallback: number,
): number {
  const kindEvents = events
    .filter((event) => event.kind === kind && event.method !== "cancelScheduledValues")
    .sort((left, right) => left.time - right.time);

  if (kindEvents.length === 0) return fallback;
  if (time <= kindEvents[0]!.time) return kindEvents[0]!.value;

  for (let index = 0; index < kindEvents.length; index += 1) {
    const current = kindEvents[index]!;
    const next = kindEvents[index + 1];

    if (time < current.time) break;

    if (!next) {
      if (current.method === "linearRampToValueAtTime" && time >= current.time) {
        return current.value;
      }
      if (current.method === "linearRampToValueAtTime") {
        const previous = kindEvents[index - 1];
        if (previous && time > previous.time) {
          const span = current.time - previous.time;
          if (span <= 0) return current.value;
          const t = (time - previous.time) / span;
          return previous.value + t * (current.value - previous.value);
        }
      }
      return current.value;
    }

    if (time >= current.time && time <= next.time) {
      if (next.method === "linearRampToValueAtTime") {
        const span = next.time - current.time;
        if (span <= 0) return next.value;
        const t = (time - current.time) / span;
        return current.value + t * (next.value - current.value);
      }
      if (time === next.time) continue;
      return current.value;
    }
  }

  return kindEvents[kindEvents.length - 1]!.value;
}
