import type { Track } from "@/lib/project/types";
import type { BounceTrackChannel } from "./bounce-schedule";
import {
  buildTrackAutomationSchedule,
  getAutomationLane,
  type TrackAutomationLane,
  type TrackAutomationSchedule,
  type TrackAutomationScheduleKnotMethod,
} from "@composer/desktop/shared/track-automation";

export type AutomationParamKind = "volume" | "pan";

type ScheduledMethod =
  | "setValueAtTime"
  | "linearRampToValueAtTime"
  | "exponentialRampToValueAtTime";

type ParamEvent = {
  method: "cancelAndHoldAtTime" | ScheduledMethod;
  time: number;
  value: number;
};

export type AppliedAutomationEvent = ParamEvent & { kind: AutomationParamKind };

export type NormalizedAutomationEvent = {
  kind: AutomationParamKind;
  method: ScheduledMethod;
  timeSeconds: number;
  value: number;
};

/** What a curve needs from a param. */
export type SchedulableParam = {
  cancelAndHoldAtTime(time: number): void;
  setValueAtTime(value: number, time: number): void;
  linearRampToValueAtTime(value: number, time: number): void;
  exponentialRampToValueAtTime(value: number, time: number): void;
};

/** Minimal AudioParam surface used by Tone nodes. */
export type ToneLikeParam = SchedulableParam & {
  cancelScheduledValues(time: number): void;
  value: number;
};

export function resolveVolumeAutomationLane(track: Track): TrackAutomationLane | undefined {
  return getAutomationLane(track.automation, "track.volume");
}

export function resolvePanAutomationLane(track: Track): TrackAutomationLane | undefined {
  return getAutomationLane(track.automation, "track.pan");
}

const KNOT_METHODS: Record<TrackAutomationScheduleKnotMethod, ScheduledMethod> = {
  set: "setValueAtTime",
  linear: "linearRampToValueAtTime",
  exponential: "exponentialRampToValueAtTime",
};

/** Moves a param along a schedule that starts at this audio time. */
export function scheduleParam(
  param: SchedulableParam,
  schedule: TrackAutomationSchedule,
  audioStartTime: number,
): ParamEvent[] {
  const { value } = schedule.initial;
  const events: ParamEvent[] = [
    // Hold, not just cancel: a ramp still running into this time, such as the end of the
    // previous cycle pass, would otherwise snap back to the value it started from.
    { method: "cancelAndHoldAtTime", time: audioStartTime, value },
    { method: "setValueAtTime", time: audioStartTime, value },
    ...schedule.points.map((knot) => ({
      method: KNOT_METHODS[knot.method],
      time: audioStartTime + knot.timeSeconds,
      value: knot.value,
    })),
  ];
  for (const event of events) {
    if (event.method === "cancelAndHoldAtTime") param.cancelAndHoldAtTime(event.time);
    else param[event.method](event.value, event.time);
  }
  return events;
}

export function applyAutomationScheduleToParam(input: {
  param: ToneLikeParam;
  schedule: TrackAutomationSchedule;
  audioStartTime: number;
  kind: AutomationParamKind;
  events?: AppliedAutomationEvent[];
}): AppliedAutomationEvent[] {
  const { param, schedule, audioStartTime, kind, events: captured = [] } = input;
  for (const event of scheduleParam(param, schedule, audioStartTime)) {
    captured.push({ kind, ...event });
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
  audioStartTime: number;
  events?: AppliedAutomationEvent[];
}): AppliedAutomationEvent[] {
  const captured = input.events ?? [];
  const track = input.track as Track;
  const shared = {
    windowStartBeat: input.windowStartBeat,
    windowEndBeat: input.windowEndBeat,
    secondsPerBeat: input.secondsPerBeat,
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
        method: ScheduledMethod;
      } => event.method !== "cancelAndHoldAtTime",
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
    cancelAndHoldAtTime(_time: number) {},
    setValueAtTime(value: number, _time: number) {
      this.value = value;
    },
    linearRampToValueAtTime(_value: number, _time: number) {},
    exponentialRampToValueAtTime(_value: number, _time: number) {},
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
    audioStartTime: input.audioStartTime,
    events: capture.events,
  });
  return capture.events;
}

export function captureBounceTrackAutomationEvents(input: {
  channel: Pick<BounceTrackChannel, "volume" | "pan" | "automation">;
  projectEndBeat: number;
  secondsPerBeat: number;
}): AppliedAutomationEvent[] {
  return captureLiveTrackAutomationEvents({
    track: input.channel,
    windowStartBeat: 0,
    windowEndBeat: input.projectEndBeat,
    secondsPerBeat: input.secondsPerBeat,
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
    .filter((event) => event.kind === kind && event.method !== "cancelAndHoldAtTime")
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
