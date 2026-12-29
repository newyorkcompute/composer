/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from "vitest";
import {
  bindSectionReorderOverlay,
  hideSectionReorderOverlay,
  paintSectionReorderOverlay,
  showSectionReorderOverlay,
} from "./section-reorder-overlay";

describe("section-reorder-overlay", () => {
  afterEach(() => {
    bindSectionReorderOverlay(null);
    document.body.replaceChildren();
  });

  it("shows, paints, and hides the floating section ghost", () => {
    const overlay = document.createElement("div");
    const label = document.createElement("span");
    label.setAttribute("data-reorder-overlay-label", "");
    overlay.append(label);
    document.body.append(overlay);
    bindSectionReorderOverlay(overlay);

    showSectionReorderOverlay({
      label: "Intro",
      color: "#336699",
      width: 120,
      height: 24,
      top: 40,
      clientX: 200,
      grabOffsetX: 30,
    });

    expect(overlay.hidden).toBe(false);
    expect(overlay.style.width).toBe("120px");
    expect(overlay.style.height).toBe("24px");
    expect(overlay.style.top).toBe("40px");
    expect(overlay.style.transform).toBe("translate3d(170px, 0px, 0px) scale(1.03)");
    expect(overlay.style.getPropertyValue("--section-color")).toBe("#336699");
    expect(label.textContent).toBe("Intro");

    paintSectionReorderOverlay(260, 30);
    expect(overlay.style.transform).toBe("translate3d(230px, 0px, 0px) scale(1.03)");

    hideSectionReorderOverlay();
    expect(overlay.hidden).toBe(true);
    expect(label.textContent).toBe("");
  });
});
