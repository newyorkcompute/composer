import type { WebContents } from "electron";
import { describe, expect, it } from "vitest";

import { getInterfaceSize, setInterfaceSize, stepInterfaceSize } from "./interface-size";

function pageAt(zoomFactor: number): WebContents {
  let factor = zoomFactor;
  return {
    getZoomFactor: () => factor,
    setZoomFactor: (next: number) => {
      factor = next;
    },
  } as WebContents;
}

describe("interface size", () => {
  it("reads back the size it sets", () => {
    const page = pageAt(1);
    setInterfaceSize(page, 125);
    expect(page.getZoomFactor()).toBe(1.25);
    expect(getInterfaceSize(page)).toBe(125);
  });

  it("gives the nearest size for a zoom between two", () => {
    expect(getInterfaceSize(pageAt(1.2))).toBe(125);
    expect(getInterfaceSize(pageAt(3))).toBe(150);
  });

  it("steps through the sizes and stops at each end", () => {
    const page = pageAt(1.25);
    stepInterfaceSize(page, 1);
    stepInterfaceSize(page, 1);
    expect(getInterfaceSize(page)).toBe(150);
    for (let step = 0; step < 6; step += 1) stepInterfaceSize(page, -1);
    expect(getInterfaceSize(page)).toBe(80);
  });
});
