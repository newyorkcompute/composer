import { describe, expect, it } from "vitest";

import { withEditorToolLock } from "./editor-tool-lock";

describe("withEditorToolLock", () => {
  it("runs editor tools one at a time", async () => {
    const order: string[] = [];
    let releaseFirst: (() => void) | undefined;
    const first = withEditorToolLock(
      () =>
        new Promise<void>((resolve) => {
          order.push("first-start");
          releaseFirst = () => {
            order.push("first-end");
            resolve();
          };
        }),
    );
    const second = withEditorToolLock(async () => {
      order.push("second");
    });

    await Promise.resolve();
    expect(order).toEqual(["first-start"]);
    releaseFirst?.();
    await Promise.all([first, second]);
    expect(order).toEqual(["first-start", "first-end", "second"]);
  });
});
