import { lineUpSidechains } from "@composer/song";
import { lineUpMix, passDevices, type MixPaths } from "@composer/song/mix-timing";
import type { TrackInserts } from "@composer/song/track-inserts";
import { insertLatencyFrames } from "./track-insert-chain";

/** How long everything has to wait in the browser's engine, in seconds. It has no plugins. */
export function lineUpBrowserMix(paths: MixPaths, sampleRate: number) {
  const { sourceOf } = lineUpSidechains(paths.tracks);
  const pass = (
    inserts: TrackInserts,
    channelId: string,
    { arrivalAt, departureFrom }: Pick<ReturnType<typeof lineUpMix>, "arrivalAt" | "departureFrom">,
  ) =>
    passDevices({
      inserts,
      arrivesAt: arrivalAt(channelId),
      latencyOf: (insert) => insertLatencyFrames([insert], sampleRate),
      sourceOf: (insert) => (insert.type === "plugin" ? null : sourceOf(insert)),
      departureFrom,
    });
  const timing = lineUpMix(
    paths,
    (inserts, channelId, soFar) => pass(inserts, channelId, soFar).departsAt - soFar.arrivalAt(channelId),
  );
  return {
    /** In samples, which exports count in. */
    latencyFrames: timing.latency,
    waitSeconds: (fromId: string, toId: string) => timing.waitBetween(fromId, toId) / sampleRate,
    /**
     * What the devices of a channel listen to, by their ids, and how much earlier than their own
     * sound that comes. Below zero, their own sound has to wait.
     */
    sidechainsOf: (channelId: string, inserts: TrackInserts) =>
      new Map(
        pass(inserts, channelId, timing).stops.flatMap(({ insert, sidechain }) =>
          sidechain
            ? [[insert.id, { trackId: sidechain.source.id, aheadSeconds: sidechain.ahead / sampleRate }] as const]
            : [],
        ),
      ),
  };
}

export type BrowserMixTiming = ReturnType<typeof lineUpBrowserMix>;
