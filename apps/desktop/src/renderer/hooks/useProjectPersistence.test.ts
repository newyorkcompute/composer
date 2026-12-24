import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_PROJECT } from "@composer/song";
import {
  PROJECT_AUTOSAVE_DEBOUNCE_MS,
  scheduleDebouncedProjectAutosave,
} from "./useProjectPersistence";

describe("scheduleDebouncedProjectAutosave", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not autosave before the debounce delay", () => {
    const onAutosave = vi.fn();
    scheduleDebouncedProjectAutosave(DEMO_PROJECT, onAutosave);

    vi.advanceTimersByTime(PROJECT_AUTOSAVE_DEBOUNCE_MS - 1);
    expect(onAutosave).not.toHaveBeenCalled();
  });

  it("autosaves committed project after the debounce delay", () => {
    const onAutosave = vi.fn();
    scheduleDebouncedProjectAutosave(DEMO_PROJECT, onAutosave);

    vi.advanceTimersByTime(PROJECT_AUTOSAVE_DEBOUNCE_MS);
    expect(onAutosave).toHaveBeenCalledOnce();
    expect(onAutosave).toHaveBeenCalledWith(DEMO_PROJECT);
  });

  it("cancels a pending autosave when cleanup runs before the delay", () => {
    const onAutosave = vi.fn();
    const cleanup = scheduleDebouncedProjectAutosave(DEMO_PROJECT, onAutosave);

    vi.advanceTimersByTime(PROJECT_AUTOSAVE_DEBOUNCE_MS - 1);
    cleanup();
    vi.advanceTimersByTime(PROJECT_AUTOSAVE_DEBOUNCE_MS);

    expect(onAutosave).not.toHaveBeenCalled();
  });

  it("reschedules when dirty content changes before the delay elapses", () => {
    const onAutosave = vi.fn();
    const firstProject = { ...DEMO_PROJECT, name: "First" };
    const secondProject = { ...DEMO_PROJECT, name: "Second" };

    const firstCleanup = scheduleDebouncedProjectAutosave(firstProject, onAutosave);
    vi.advanceTimersByTime(PROJECT_AUTOSAVE_DEBOUNCE_MS - 1);
    firstCleanup();

    scheduleDebouncedProjectAutosave(secondProject, onAutosave);
    vi.advanceTimersByTime(PROJECT_AUTOSAVE_DEBOUNCE_MS);

    expect(onAutosave).toHaveBeenCalledOnce();
    expect(onAutosave).toHaveBeenCalledWith(secondProject);
  });
});
