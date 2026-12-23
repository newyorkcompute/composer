import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderOffline } from "./render-offline";

const tone = vi.hoisted(() => ({ context: "live" as unknown }));

vi.mock("tone", () => ({
  getContext: () => tone.context,
  setContext: (context: unknown) => {
    tone.context = context;
  },
  OfflineContext: class {
    render = async () => ({ renderedBy: this });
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
});
