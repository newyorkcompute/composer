// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { EMPTY_PROJECT } from "@composer/song";
import {
  getActiveEditingSurface,
  setActiveEditingSurface,
} from "@/lib/editor/active-editing-surface";
import { useDetailPanel } from "./useDetailPanel";

it("opens and closes the mixer, and takes the keys over from the notes", () => {
  const { result } = renderHook(() => useDetailPanel(EMPTY_PROJECT, vi.fn()));
  act(() => result.current.openClipEditor());
  act(() => setActiveEditingSurface("piano-roll"));

  act(() => result.current.toggleMixer());
  expect(result.current).toMatchObject({ view: "mixer", collapsed: false });
  expect(getActiveEditingSurface()).toBe("arrangement");

  act(() => result.current.toggleMixer());
  expect(result.current.collapsed).toBe(true);
});
