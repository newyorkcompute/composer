import { describe, expect, it } from "vitest";
import type { UIMessage } from "ai";
import { DEMO_PROJECT } from "@composer/song";
import { findWrittenPart, writtenClipIds } from "./written-part";

const tool = (output: unknown, state = "output-available") =>
  ({ type: "tool-writeMidi", toolCallId: "1", state, input: {}, output }) as unknown as UIMessage["parts"][number];

describe("what a reply wrote", () => {
  it("collects the clips of all its tools once", () => {
    const parts = [
      { type: "text", text: "Done" } as const,
      tool({ writtenClipIds: ["a", "b"] }),
      tool({ writtenClipIds: ["b", "c"] }),
      tool({ ok: true }),
      tool(undefined, "input-available"),
    ];
    expect(writtenClipIds({ id: "m", role: "assistant", parts })).toEqual(["a", "b", "c"]);
  });

  it("finds where they are now, and nothing once they are gone", () => {
    const [first, second] = DEMO_PROJECT.tracks.filter(({ clips }) => clips.length > 0);
    const clips = [first.clips[0], second.clips[0]];
    const part = findWrittenPart(DEMO_PROJECT, [...clips.map(({ id }) => id), "deleted"]);
    expect(part).toMatchObject({
      trackIds: [first.id, second.id],
      startBeat: Math.min(...clips.map(({ startBeat }) => startBeat)),
      endBeat: Math.max(...clips.map(({ startBeat, durationBeats }) => startBeat + durationBeats)),
    });
    expect(findWrittenPart(DEMO_PROJECT, ["deleted"])).toBeNull();
  });
});
