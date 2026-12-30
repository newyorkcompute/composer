import { afterEach, describe, expect, it, vi } from "vitest";

import { appMetadata } from "./app-metadata";

describe("app metadata", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("gives a build that isn't a release its own name and icon", () => {
    expect(appMetadata.displayName).toBe("Composer Dev");
    expect(appMetadata.iconName).toBe("ComposerDev");
  });

  it("keeps the name, icon and identity of a release", async () => {
    vi.stubEnv("COMPOSER_RELEASE", "1");
    vi.resetModules();
    const { appMetadata: release } = await import("./app-metadata");
    expect(release.displayName).toBe("Composer");
    expect(release.iconName).toBe("Composer");
    expect(release.productName).toBe(appMetadata.productName);
    expect(release.appBundleId).toBe(appMetadata.appBundleId);
  });

  it("defines desktop bundle identifiers", () => {
    expect(appMetadata.productName).toBe("Composer");
    expect(appMetadata.appBundleId).toBe("com.newyorkcompute.composer");
    expect(appMetadata.executableName).toBe("Composer");
  });
});
