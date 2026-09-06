import { describe, expect, it } from "vitest";

import {
  currentPreviewManifestSyncToken,
  nextPreviewManifestSyncToken,
} from "@/lib/preview/preview-manifest-sync-token";

describe("preview manifest sync token", () => {
  it("uses one monotonic counter for sync and clear", () => {
    const first = nextPreviewManifestSyncToken();
    const second = nextPreviewManifestSyncToken();
    expect(second).toBe(first + 1);
    expect(currentPreviewManifestSyncToken()).toBe(second);
  });
});
