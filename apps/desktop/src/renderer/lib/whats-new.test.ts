import { expect, it } from "vitest";

import desktopPackage from "../../../package.json";
import { WHATS_NEW } from "./whats-new";

it("says what is new in the version that is about to be released", () => {
  expect(WHATS_NEW.version).toBe(desktopPackage.version);
  expect(WHATS_NEW.points.length).toBeGreaterThan(0);
  expect(WHATS_NEW.points.length).toBeLessThanOrEqual(3);
  expect(WHATS_NEW.points.every((point) => point.trim())).toBe(true);
});
