import { expect, it, vi } from "vitest";
import { createPeakHold } from "./peak-hold";

it("keeps the loudest level until playback starts again or it is reset", () => {
  const hold = createPeakHold();
  const changed = vi.fn();
  hold.subscribe(changed);
  expect(hold.getDb()).toBeNull();

  hold.hear(0.5, true);
  hold.hear(0.25, true);
  hold.hear(0, false);
  expect(hold.getDb()).toBe(-6);
  expect(changed).toHaveBeenCalledOnce();

  hold.hear(0.1, true);
  expect(hold.getDb()).toBe(-20);
  hold.reset();
  expect(hold.getDb()).toBeNull();
});
