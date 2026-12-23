import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TRACK_ACCENT_SLOT_COUNT } from "@/lib/editor/track-accent-color";
import { PALETTE } from "./palette";

describe("PALETTE", () => {
  it("offers the track colors that globals.css defines, then gray", () => {
    const css = readFileSync(new URL("../../globals.css", import.meta.url), "utf8");
    const trackColors = [...css.matchAll(/--track-\d: (#\w{6});/g)].map((match) => match[1]);

    expect(trackColors).toHaveLength(TRACK_ACCENT_SLOT_COUNT);
    expect(Object.values(PALETTE)).toEqual([...trackColors, PALETTE.gray]);
  });
});
