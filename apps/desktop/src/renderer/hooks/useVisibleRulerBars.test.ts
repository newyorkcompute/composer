// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useVisibleRulerBars } from "./useVisibleRulerBars";

describe("useVisibleRulerBars", () => {
  it("follows the ruler's drawn width, so bars that a zoom preview brings in show at once", () => {
    const scroll = document.createElement("div");
    scroll.className = "editor-timeline-scroll";
    const ruler = document.createElement("div");
    scroll.append(ruler);
    let width = 6400;
    ruler.getBoundingClientRect = () => ({ width }) as DOMRect;
    Object.defineProperty(scroll, "clientWidth", { value: 800 });

    const { result } = renderHook(() => useVisibleRulerBars({ current: ruler }, 4, 64));
    expect(result.current).toEqual({ barRange: { startBar: 0, endBar: 10 }, labelStep: 1 });

    width = 1600;
    act(() => {
      scroll.dispatchEvent(new Event("scroll"));
    });
    expect(result.current).toEqual({ barRange: { startBar: 0, endBar: 34 }, labelStep: 4 });
  });
});
