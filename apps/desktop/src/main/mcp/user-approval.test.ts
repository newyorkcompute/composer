import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MAX_PAID_CALLS } from "../../shared/paid-calls";
import { OtherAppCalls } from "./user-approval";

const ASKS = { status: "confirmation-required", message: 'Adding "Kick.wav" uses 1 Splice credit.' };

describe("tool calls of other apps", () => {
  const callTool = vi.fn(async (_name: string, input: unknown): Promise<unknown> =>
    (input as { confirmCredit?: boolean }).confirmCredit === false ? ASKS : { ok: true },
  );
  const ask = vi.fn(async () => true);
  let calls: OtherAppCalls;
  const call = (name: string, input: unknown) => calls.guard({ callTool }).callTool(name, input);
  const layer = () => call("addLayer", {});
  const layers = async (count: number) => {
    for (let index = 0; index < count; index += 1) await layer();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    calls = new OtherAppCalls(ask);
  });
  afterEach(() => vi.useRealTimers());

  it("uses a Splice credit only once the user agreed in Composer, whatever the app says", async () => {
    const add = () => call("addSpliceSound", { soundId: "1", confirmCredit: true });
    ask.mockResolvedValueOnce(false);
    expect(await add()).toMatchObject({ ok: false, status: "declined" });
    expect(callTool.mock.calls).toEqual([["addSpliceSound", { soundId: "1", confirmCredit: false }]]);
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ detail: expect.stringContaining("Kick.wav") }));

    // Asking again and again must not wear the user down.
    expect(await add()).toMatchObject({ status: "declined" });
    expect(await layer()).toMatchObject({ status: "declined" });
    expect(ask).toHaveBeenCalledOnce();
    expect(callTool).toHaveBeenCalledOnce();

    vi.advanceTimersByTime(11 * 60_000);
    expect(await add()).toEqual({ ok: true });
    expect(ask).toHaveBeenCalledTimes(2);
    expect(callTool).toHaveBeenLastCalledWith("addSpliceSound", { soundId: "1", confirmCredit: true });
  });

  it("doesn't ask when the sound can't be added anyway", async () => {
    callTool.mockResolvedValueOnce({ status: "splice-not-connected" });
    expect(await call("addSpliceSound", {})).toEqual({ status: "splice-not-connected" });
    expect(ask).not.toHaveBeenCalled();
  });

  it("asks after many paid calls in an hour, also when they come at once or from new connections", async () => {
    await Promise.all(Array.from({ length: MAX_PAID_CALLS }, layer));
    await call("setTempo", {});
    expect(ask).not.toHaveBeenCalled();
    await layer();
    expect(ask).toHaveBeenCalledOnce();
    await layers(MAX_PAID_CALLS - 1);
    expect(ask).toHaveBeenCalledOnce();

    vi.advanceTimersByTime(61 * 60_000);
    await layers(MAX_PAID_CALLS);
    expect(ask).toHaveBeenCalledOnce();
  });

  it("refuses for a while after a no, without asking again", async () => {
    await layers(MAX_PAID_CALLS);
    ask.mockResolvedValueOnce(false);
    expect(await layer()).toMatchObject({ status: "declined" });
    expect(await layer()).toMatchObject({ status: "declined" });
    expect(ask).toHaveBeenCalledOnce();
    expect(callTool).toHaveBeenCalledTimes(MAX_PAID_CALLS);

    vi.advanceTimersByTime(11 * 60_000);
    expect(await layer()).toEqual({ ok: true });
    expect(ask).toHaveBeenCalledTimes(2);
  });
});
