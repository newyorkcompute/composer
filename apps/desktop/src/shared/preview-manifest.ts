export const PREVIEW_MANIFEST_VERSION = 1;
export const PREVIEW_MANIFEST_FILENAME = ".composer-preview-manifest.json";
export const MAX_PREVIEW_MANIFEST_ENTRIES = 128;
export const MAX_PREVIEW_MANIFEST_BYTES = 32 * 1024;

export type PreviewManifestV1 = {
  version: 1;
  projectGeneration: number;
  assets: string[];
};

export type SyncPreviewManifestInput = {
  projectGeneration: number;
  assets: string[];
};
