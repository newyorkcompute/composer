import { describe, expect, it } from "vitest";
import { lineUpSidechains, sidechainChoices, sidechainTracks } from "./sidechains";
import { createPluginInsert, withSidechain } from "./track-inserts";

/** A track with a plugin for each track that it listens to. */
const track = (id: string, ...sources: string[]) => ({
  id,
  inserts: withSources(sources),
});
const withSources = (sources: string[]) =>
  sources.flatMap((source) => withSidechain([createPluginInsert("Kickstart", source)], source, source));
const ids = (tracks: readonly { id: string }[]) => tracks.map(({ id }) => id);

describe("sidechains", () => {
  it("play a track before the ones that listen to it", () => {
    const tracks = [track("pad", "bass"), track("bass", "kick"), track("kick"), track("keys")];
    const { order, sourceOf } = lineUpSidechains(tracks);
    expect(ids(order)).toEqual(["kick", "bass", "pad", "keys"]);
    expect(sourceOf(tracks[1]!.inserts[0]!)).toBe(tracks[2]);
  });

  it("leave out a track that is gone, and one that would go in a circle", () => {
    const tracks = [track("a", "b", "gone", "a"), track("b", "a")];
    const { order, sourceOf } = lineUpSidechains(tracks);
    expect(ids(order)).toEqual(["b", "a"]);
    expect(tracks[0]!.inserts.map(sourceOf)).toEqual([tracks[1], null, null]);
    expect(sourceOf(tracks[1]!.inserts[0]!)).toBeNull();
  });

  it("find all that some channels need", () => {
    const tracks = [track("pad", "bass"), track("bass", "kick"), track("kick"), track("keys", "pad")];
    expect(ids(sidechainTracks(tracks, [tracks[0]!]))).toEqual(["bass", "kick"]);
    expect(sidechainTracks(tracks, [tracks[2]!])).toEqual([]);
    const circle = [track("a", "b"), track("b", "a")];
    expect(ids(sidechainTracks(circle, [circle[0]!]))).toEqual(["a", "b"]);
  });

  it("offer only tracks that don't listen to this one", () => {
    const tracks = [track("pad", "bass"), track("bass", "kick"), track("kick")];
    expect(ids(sidechainChoices(tracks, "kick"))).toEqual([]);
    expect(ids(sidechainChoices(tracks, "bass"))).toEqual(["kick"]);
    expect(ids(sidechainChoices(tracks, "master"))).toEqual(["pad", "bass", "kick"]);
  });
});
