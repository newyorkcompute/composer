import { describe, expect, it } from "vitest";
import { EMPTY_PROJECT } from "@composer/song";
import { formatProjectContext } from "@composer/desktop/shared/format-project-context";
import { buildCompactProjectContext } from "./context";

describe("buildCompactProjectContext", () => {
  it("describes a new project that has no tracks yet", () => {
    const context = buildCompactProjectContext(EMPTY_PROJECT);
    expect(context.tracks).toEqual([]);
    expect(formatProjectContext(context, undefined)).toContain(
      "Tracks: none yet. Tools that add audio create their own track.",
    );
  });
});
