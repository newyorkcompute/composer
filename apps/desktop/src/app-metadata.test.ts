import { describe, expect, it } from "vitest";

import { appMetadata } from "./app-metadata";

describe("app metadata", () => {
  it("defines desktop bundle identifiers", () => {
    expect(appMetadata.productName).toBe("Composer");
    expect(appMetadata.appBundleId).toBe("com.newyorkcompute.composer");
    expect(appMetadata.executableName).toBe("Composer");
  });
});
