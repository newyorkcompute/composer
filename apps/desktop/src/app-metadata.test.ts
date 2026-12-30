import { afterEach, describe, expect, it, vi } from "vitest";

import { appMetadata } from "./app-metadata";

describe("app metadata", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("gives a build that isn't a release its own name and icon", () => {
    expect(appMetadata.productName).toBe("Composer Dev");
    expect(appMetadata.iconName).toBe("ComposerDev");
  });

  it("keeps the name, icon and identity of a release", async () => {
    vi.stubEnv("COMPOSER_RELEASE", "1");
    vi.resetModules();
    const { appMetadata: release } = await import("./app-metadata");
    expect(release.productName).toBe("Composer");
    expect(release.iconName).toBe("Composer");
    expect(release.appBundleId).toBe(appMetadata.appBundleId);
  });

  it("keeps people's own ChatGPT plans out of releases", async () => {
    expect(appMetadata.offersChatGptPlan).toBe(true);
    vi.stubEnv("COMPOSER_RELEASE", "1");
    vi.resetModules();
    expect((await import("./app-metadata")).appMetadata.offersChatGptPlan).toBe(false);
  });

  it("keeps the bundle identifier", () => {
    expect(appMetadata.appBundleId).toBe("com.newyorkcompute.composer");
  });
});
