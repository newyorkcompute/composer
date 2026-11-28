import { describe, expect, it } from "vitest";
import { projectWindowTitle } from "./project-window-title";

describe("projectWindowTitle", () => {
  it("uses the song name as the window title", () => {
    expect(projectWindowTitle("Neon Pulse")).toBe("Neon Pulse");
  });

  it("falls back to the app name when the song name is blank", () => {
    expect(projectWindowTitle("")).toBe("Composer");
    expect(projectWindowTitle("   ")).toBe("Composer");
  });
});
