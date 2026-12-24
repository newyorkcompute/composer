// @vitest-environment jsdom
import "../../test/setup-react";
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DEMO_PROJECT } from "@composer/song/demo";
import { createInitialStore } from "@composer/song/store";
import { useStableChatToolDeps } from "./useStableChatToolDeps";

describe("useStableChatToolDeps", () => {
  it("keeps stable identity while reading the latest store snapshot", () => {
    const dispatch = vi.fn();
    const storeA = createInitialStore(DEMO_PROJECT);
    const storeB = createInitialStore({
      ...DEMO_PROJECT,
      name: "Updated project",
    });

    const { result, rerender } = renderHook(
      ({ store, projectGeneration }) =>
        useStableChatToolDeps(store, dispatch, projectGeneration),
      { initialProps: { store: storeA, projectGeneration: 0 } },
    );

    const firstDeps = result.current;
    rerender({ store: storeB, projectGeneration: 1 });
    expect(result.current).toBe(firstDeps);
    expect(result.current.getStore()).toBe(storeB);
    expect(result.current.getProjectGeneration()).toBe(1);
  });
});
