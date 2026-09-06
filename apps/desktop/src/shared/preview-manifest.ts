export const PREVIEW_MANIFEST_VERSION = 1;
export const PREVIEW_MANIFEST_FILENAME = ".composer-preview-manifest.json";
export const MAX_PREVIEW_MANIFEST_ENTRIES = 128;
export const MAX_PREVIEW_MANIFEST_BYTES = 32 * 1024;

export type PreviewManifestV1 = {
  version: 1;
  projectId?: string;
  projectGeneration: number;
  assets: string[];
};

export type SyncPreviewManifestInput = {
  projectId?: string;
  projectGeneration: number;
  assets: string[];
};

export type PreviewManifestCleanupResult = {
  discardedStalePreview: boolean;
  removedAssetCount: number;
  quarantinedCorruptManifest?: boolean;
};

export type PreviewManifestMigrationResult =
  | { status: "migrated" }
  | { status: "skipped"; reason: "missing" }
  | {
      status: "quarantined";
      reason: "corrupt" | "oversized" | "symlink" | "invalid";
    }
  | { status: "failed"; reason: "write" };
