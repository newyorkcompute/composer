import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isRecordActive,
  requestRecordStop,
  setRecordActive,
  setRecordStopHandler,
} from "./record-lock";

describe("record lock", () => {
  afterEach(() => {
    setRecordActive(false);
    setRecordStopHandler(null);
  });

  it("starts inactive", () => {
    expect(isRecordActive()).toBe(false);
  });

  it("tracks active recording sessions", () => {
    setRecordActive(true);
    expect(isRecordActive()).toBe(true);

    setRecordActive(false);
    expect(isRecordActive()).toBe(false);
  });

  it("invokes the registered stop handler", () => {
    const stop = vi.fn();
    setRecordStopHandler(stop);
    requestRecordStop();
    expect(stop).toHaveBeenCalledOnce();
  });
});
