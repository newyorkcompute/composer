import { afterEach, expect, it, vi } from "vitest";

import { Refusal } from "./refusal";

vi.mock("server-only", () => ({}));
afterEach(() => vi.useRealTimers());

it.each([
  ["2027-01-01T00:00:00Z", "in 24 hours"],
  ["2027-01-01T18:30:00Z", "in 6 hours"],
  ["2027-01-01T23:10:00Z", "within an hour"],
])("says at %s that free credits go on %s", (now, wait) => {
  vi.useFakeTimers({ now: new Date(now) });
  expect(new Refusal("account_trial_cap").message).toContain(`You can use more of them ${wait}`);
});
