import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderOffline, type ScheduleDuringRender } from "./render-offline";

const tone = vi.hoisted(() => ({ context: "live" as unknown }));

/** Renders in quarter-second steps, stopping where it was asked to. */
class FakeNativeContext {
  seconds = 0;
  private pauses = new Map<number, () => void>();
  private resumed = () => {};
  constructor(private durationSeconds: number) {}
  /** The browser refuses to pause in a render's last block of 128 samples. */
  suspend = (seconds: number) =>
    seconds + 128 / 44100 >= this.durationSeconds
      ? Promise.reject(new Error("too late to pause"))
      : new Promise<void>((resolve) => this.pauses.set(seconds, resolve));
  resume = async () => this.resumed();
  async render() {
    for (; this.seconds < this.durationSeconds; this.seconds += 0.25) {
      const pause = this.pauses.get(this.seconds);
      if (!pause) continue;
      const resumed = new Promise<void>((resolve) => (this.resumed = resolve));
      pause();
      await resumed;
    }
  }
}

vi.mock("tone", () => ({
  getContext: () => tone.context,
  setContext: (context: unknown) => {
    tone.context = context;
  },
  OfflineContext: class {
    rawContext;
    constructor(_channels: number, durationSeconds: number) {
      this.rawContext = { _nativeContext: new FakeNativeContext(durationSeconds) };
    }
    render = async () => {
      await this.rawContext._nativeContext.render();
      return { renderedBy: this };
    };
  },
}));

describe("renderOffline", () => {
  beforeEach(() => {
    tone.context = "live";
  });

  it("gives each parallel render its own context and leaves the live one in place", async () => {
    const seen: unknown[] = [];
    const release: Array<() => void> = [];
    const render = () =>
      renderOffline(
        (context) => {
          seen.push(context, tone.context);
          return new Promise<void>((resolve) => release.push(resolve));
        },
        1,
        2,
        44100,
      );

    const first = render();
    expect(tone.context).toBe("live");
    const second = render();
    expect(tone.context).toBe("live");

    // Finish in the order they started, which is what stranded the live context.
    release[0]!();
    const firstResult = await first;
    release[1]!();
    const secondResult = await second;

    const [firstContext, firstShared, secondContext, secondShared] = seen;
    expect(firstShared).toBe(firstContext);
    expect(secondShared).toBe(secondContext);
    expect(firstContext).not.toBe(secondContext);
    expect(firstResult).toEqual({ renderedBy: firstContext });
    expect(secondResult).toEqual({ renderedBy: secondContext });
    expect(tone.context).toBe("live");
  });

  it("restores the live context when building the graph throws", async () => {
    const render = renderOffline(
      () => {
        throw new Error("no graph");
      },
      1,
      2,
      44100,
    );

    await expect(render).rejects.toThrow("no graph");
    expect(tone.context).toBe("live");
  });

  /** Notes where the render was as each event ran. */
  async function renderEvents(
    add: (schedule: ScheduleDuringRender, log: (time: number) => () => void) => void,
    durationSeconds = 10,
  ) {
    const ran: Array<{ time: number; renderedTo: number }> = [];
    await renderOffline(
      async (context, schedule) => {
        const native = (context as unknown as { rawContext: { _nativeContext: FakeNativeContext } })
          .rawContext._nativeContext;
        add(schedule, (time) => () => ran.push({ time, renderedTo: native.seconds }));
      },
      durationSeconds,
      2,
      44100,
    );
    return ran;
  }

  it("runs each event in order, before the render reaches it but not long before", async () => {
    const times = [9.9, 0, 3.5, 1, 6, 2.999];
    const ran = await renderEvents((schedule, log) => {
      for (const time of times) schedule(time, log(time));
    });

    expect(ran.map(({ time }) => time)).toEqual([...times].sort((a, b) => a - b));
    for (const { time, renderedTo } of ran) {
      expect(renderedTo).toBeLessThanOrEqual(time);
      expect(time - renderedTo).toBeLessThanOrEqual(0.5);
    }
  });

  it("finishes when a note is still held at the end of the song", async () => {
    const ran = await renderEvents((schedule, log) => {
      schedule(0.6, log(0.6));
      schedule(5, log(5));
    }, 1.001);

    expect(ran.map(({ time }) => time)).toEqual([0.6]);
  });

  it("fails, instead of hanging, when an event throws mid-render", async () => {
    await expect(
      renderEvents((schedule) => {
        schedule(5, () => {
          throw new Error("no sound");
        });
      }),
    ).rejects.toThrow("no sound");
  });
});
