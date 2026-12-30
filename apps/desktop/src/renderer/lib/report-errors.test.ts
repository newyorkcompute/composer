// @vitest-environment jsdom
import { expect, it, vi } from "vitest";

import { reportErrors } from "./report-errors";

it("passes on errors that nothing caught, but not a stop or a notice without an error", () => {
  const error = vi.fn().mockResolvedValue(undefined);
  window.composer = { reports: { error } } as never;
  reportErrors();
  const fail = (thrown: unknown) => window.dispatchEvent(new ErrorEvent("error", { error: thrown }));

  fail(new TypeError("Broken"));
  fail(new DOMException("Stopped", "AbortError"));
  fail(null);
  expect(error.mock.calls).toEqual([
    [{ name: "TypeError", message: "Broken", stack: expect.stringContaining("report-errors.test") }],
  ]);
});
