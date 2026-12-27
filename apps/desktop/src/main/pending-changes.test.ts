import { afterEach, describe, expect, it, vi } from "vitest";

import { PendingChanges } from "./pending-changes";

afterEach(() => {
  vi.useRealTimers();
});

describe("PendingChanges", () => {
  it("asks the page once for everyone who waits", async () => {
    const requestAutosave = vi.fn();
    const changes = new PendingChanges(requestAutosave);

    const saves = [changes.save(), changes.save()];
    changes.settle(1, true);

    expect(await Promise.all(saves)).toEqual([true, true]);
    expect(requestAutosave).toHaveBeenCalledOnce();
  });

  it("gives up on a page that does not answer", async () => {
    vi.useFakeTimers();
    const saving = new PendingChanges(() => undefined).save();

    await vi.advanceTimersByTimeAsync(10_000);

    expect(await saving).toBe(false);
  });

  it("does not take a late answer for a newer one", async () => {
    vi.useFakeTimers();
    const changes = new PendingChanges(() => undefined);
    void changes.save();
    await vi.advanceTimersByTimeAsync(10_000);

    const saving = changes.save();
    changes.settle(1, true);
    changes.settle(2, false);

    expect(await saving).toBe(false);
  });
});
