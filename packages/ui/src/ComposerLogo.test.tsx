// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ComposerLogo } from "./ComposerLogo";
import { LOGO_SLICE_PATHS } from "./logo-motion";
import { meterAnimationRunner } from "./meter-animation-runner";

afterEach(() => vi.restoreAllMocks());

function showLogo(isPlaying: boolean, reducedMotion = false) {
  vi.spyOn(window, "matchMedia").mockReturnValue({ matches: reducedMotion } as MediaQueryList);
  const register = vi.spyOn(meterAnimationRunner, "register").mockImplementation(() => {});
  vi.spyOn(meterAnimationRunner, "ensureRunning").mockImplementation(() => {});
  const { container, unmount } = render(<ComposerLogo isPlaying={isPlaying} />);
  const slices = [...container.querySelectorAll("path")];
  return {
    unmount,
    frame: register.mock.calls[0]![1],
    lights: () => slices.map((slice) => Number(slice.getAttribute("opacity"))),
  };
}

describe("ComposerLogo", () => {
  it("lets a light cross its slices while the song plays", () => {
    const { frame, lights } = showLogo(true);
    expect(lights()).toHaveLength(LOGO_SLICE_PATHS.length);
    expect(frame(500)).toBe(true);
    expect(new Set(lights()).size).toBeGreaterThan(1);
  });

  it.each([
    ["the song is stopped", false, false],
    ["the system asks for less motion", true, true],
  ])("stays still and fully lit when %s", (_when, isPlaying, reducedMotion) => {
    const { frame, lights } = showLogo(isPlaying, reducedMotion);
    expect(frame(500)).toBe(false);
    expect(new Set(lights())).toEqual(new Set([1]));
  });

  it("stops its animation when it goes away", () => {
    const unregister = vi.spyOn(meterAnimationRunner, "unregister");
    showLogo(true).unmount();
    expect(unregister).toHaveBeenCalledOnce();
  });
});
