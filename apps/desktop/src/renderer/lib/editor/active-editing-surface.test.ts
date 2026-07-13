import { describe, expect, it, vi } from "vitest";
import {
  focusClipById,
  getActiveEditingSurface,
  setActiveEditingSurface,
  subscribeActiveEditingSurface,
} from "./active-editing-surface";

describe("active editing surface", () => {
  it("defaults to arrangement", () => {
    setActiveEditingSurface("arrangement");
    expect(getActiveEditingSurface()).toBe("arrangement");
  });

  it("switches surface and notifies subscribers", () => {
    setActiveEditingSurface("arrangement");
    let notified = 0;
    const unsubscribe = subscribeActiveEditingSurface(() => {
      notified += 1;
    });

    setActiveEditingSurface("piano-roll");
    expect(getActiveEditingSurface()).toBe("piano-roll");
    expect(notified).toBe(1);

    setActiveEditingSurface("piano-roll");
    expect(notified).toBe(1);

    unsubscribe();
    setActiveEditingSurface("arrangement");
    expect(notified).toBe(1);
    expect(getActiveEditingSurface()).toBe("arrangement");
  });

  it("focuses clip elements with selector-unsafe ids without throwing", () => {
    class MockHTMLElement {
      dataset: { clipId?: string } = {};
      focus = vi.fn();
    }
    vi.stubGlobal("HTMLElement", MockHTMLElement);

    const createClip = (clipId: string) => {
      const el = new MockHTMLElement();
      el.dataset.clipId = clipId;
      return el;
    };

    const safeClip = createClip("clip-a");
    const unsafeId = 'clip-"a"][data-clip-id="x';
    const unsafeClip = createClip(unsafeId);
    const root = {
      querySelectorAll: () => [safeClip, unsafeClip],
    };

    expect(() => focusClipById(root as unknown as ParentNode, unsafeId)).not.toThrow();
    expect(unsafeClip.focus).toHaveBeenCalledTimes(1);

    focusClipById(root as unknown as ParentNode, "clip-a");
    expect(safeClip.focus).toHaveBeenCalledTimes(1);

    vi.unstubAllGlobals();
  });
});
