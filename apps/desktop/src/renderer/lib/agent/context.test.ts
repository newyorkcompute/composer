import { describe, expect, it } from "vitest";
import { EMPTY_PROJECT } from "@composer/song";
import { formatProjectContext } from "@composer/assistant/format-project-context";
import { buildCompactProjectContext } from "./context";

describe("buildCompactProjectContext", () => {
  it("describes a new project that has no tracks yet", () => {
    const context = buildCompactProjectContext(EMPTY_PROJECT);
    expect(context.tracks).toEqual([]);
    expect(formatProjectContext(context, undefined)).toContain(
      "Tracks: none yet. Tools that add audio create their own track.",
    );
  });

  it("lists the plugins that can play, and doesn't mention them otherwise", () => {
    const context = buildCompactProjectContext(EMPTY_PROJECT, ["Serum2", "x".repeat(500)]);
    expect(formatProjectContext(context, undefined)).toContain('MIDI tracks: ["Serum2"]');
    expect(buildCompactProjectContext(EMPTY_PROJECT, [])).not.toHaveProperty("plugins");
  });
});
