import { describe, expect, it } from "vitest";
import {
  DuplicateMusicRequestError,
  MusicRequestRegistry,
} from "./music-request-registry";

const REQUEST_A = "00000000-0000-4000-8000-000000000001";
const REQUEST_B = "00000000-0000-4000-8000-000000000002";

describe("MusicRequestRegistry", () => {
  it("registers and releases active requests", () => {
    const registry = new MusicRequestRegistry();
    const signal = registry.register(REQUEST_A);

    expect(registry.has(REQUEST_A)).toBe(true);
    expect(signal.aborted).toBe(false);

    registry.release(REQUEST_A);
    expect(registry.has(REQUEST_A)).toBe(false);
  });

  it("rejects duplicate active request ids", () => {
    const registry = new MusicRequestRegistry();
    registry.register(REQUEST_A);

    expect(() => registry.register(REQUEST_A)).toThrow(DuplicateMusicRequestError);
    expect(registry.has(REQUEST_A)).toBe(true);
  });

  it("cancels a registered request before it completes", () => {
    const registry = new MusicRequestRegistry();
    const signal = registry.register(REQUEST_A);

    expect(registry.cancel(REQUEST_A)).toBe(true);
    expect(signal.aborted).toBe(true);
    expect(registry.has(REQUEST_A)).toBe(true);
    expect(registry.cancel(REQUEST_A)).toBe(true);
    expect(() => registry.register(REQUEST_A)).toThrow(DuplicateMusicRequestError);

    registry.release(REQUEST_A);
    expect(registry.has(REQUEST_A)).toBe(false);
  });

  it("treats cancel as idempotent for unknown request ids", () => {
    const registry = new MusicRequestRegistry();
    expect(registry.cancel("00000000-0000-4000-8000-000000000099")).toBe(false);
    expect(registry.cancel("00000000-0000-4000-8000-000000000099")).toBe(false);
  });

  it("does not cancel unrelated concurrent request ids", () => {
    const registry = new MusicRequestRegistry();
    const first = registry.register(REQUEST_A);
    const second = registry.register(REQUEST_B);

    expect(registry.cancel(REQUEST_A)).toBe(true);

    expect(first.aborted).toBe(true);
    expect(second.aborted).toBe(false);
    expect(registry.has(REQUEST_B)).toBe(true);
  });
});
