/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from "vitest";
import {
  bindTrackReorderOverlay,
  hideTrackReorderOverlay,
  paintTrackReorderOverlay,
  showTrackReorderOverlay,
} from "./track-reorder-overlay";

describe("track-reorder-overlay", () => {
  afterEach(() => {
    bindTrackReorderOverlay(null);
    document.body.replaceChildren();
  });

  it("shows, paints, and hides the floating overlay", () => {
    const overlay = document.createElement("div");
    const accent = document.createElement("div");
    accent.setAttribute("data-reorder-overlay-accent", "");
    const label = document.createElement("span");
    label.setAttribute("data-reorder-overlay-label", "");
    overlay.append(accent, label);
    document.body.append(overlay);
    bindTrackReorderOverlay(overlay);

    showTrackReorderOverlay({
      label: "Drums",
      accentColor: "var(--track-0)",
      left: 12,
      width: 240,
      height: 48,
      clientY: 120,
      grabOffsetY: 20,
    });

    expect(overlay.hidden).toBe(false);
    expect(overlay.style.left).toBe("12px");
    expect(overlay.style.width).toBe("240px");
    expect(overlay.style.height).toBe("48px");
    expect(overlay.style.transform).toBe("translate3d(0px, 100px, 0px) scale(1.02)");
    expect(label.textContent).toBe("Drums");
    expect(accent.style.getPropertyValue("--track-accent")).toBe("var(--track-0)");

    paintTrackReorderOverlay(160, 20);
    expect(overlay.style.transform).toBe("translate3d(0px, 140px, 0px) scale(1.02)");

    hideTrackReorderOverlay();
    expect(overlay.hidden).toBe(true);
    expect(label.textContent).toBe("");
  });
});
