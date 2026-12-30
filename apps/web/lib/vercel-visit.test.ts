import { afterEach, describe, expect, it, vi } from "vitest";

import { vercelVisit } from "./vercel-visit";

const visit = (url = "https://composer.test/pricing") => vercelVisit({ type: "pageview", url });

afterEach(() => vi.unstubAllGlobals());

describe("what Vercel counts", () => {
  it("leaves codes out of the address", () => {
    vi.stubGlobal("navigator", { doNotTrack: null });
    expect(visit("https://composer.test/oauth/consent?authorization_id=secret#secret")).toEqual({
      type: "pageview",
      url: "https://composer.test/oauth/consent",
    });
  });

  it.each([
    ["asked not to be tracked", { doNotTrack: "1" }],
    ["opted out of tracking", { doNotTrack: null, globalPrivacyControl: true }],
  ])("doesn't count someone who %s", (_, browser) => {
    vi.stubGlobal("navigator", browser);
    expect(visit()).toBeNull();
  });
});
