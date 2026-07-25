import { afterEach, describe, expect, it, vi } from "vitest";
import { createPointerClientXCoalescer } from "./pointer-client-x-coalescer";

describe("createPointerClientXCoalescer", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("coalesces multiple queue calls into one rAF apply", () => {
    const apply = vi.fn();
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    const coalescer = createPointerClientXCoalescer(apply);
    coalescer.queue(10);
    coalescer.queue(20);
    coalescer.queue(30);

    expect(apply).not.toHaveBeenCalled();
    expect(rafCallbacks).toHaveLength(1);

    rafCallbacks[0](0);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith(30);

    coalescer.dispose();
  });

  it("flush applies immediately and cancels pending queue work", () => {
    const apply = vi.fn();
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    const coalescer = createPointerClientXCoalescer(apply);
    coalescer.queue(10);
    coalescer.flush(40);

    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith(40);

    rafCallbacks.forEach((cb) => cb(0));
    expect(apply).toHaveBeenCalledTimes(1);

    coalescer.dispose();
  });

  it("cancel drops pending queue work", () => {
    const apply = vi.fn();
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    const coalescer = createPointerClientXCoalescer(apply);
    coalescer.queue(10);
    coalescer.cancel();

    rafCallbacks.forEach((cb) => cb(0));
    expect(apply).not.toHaveBeenCalled();
  });
});
