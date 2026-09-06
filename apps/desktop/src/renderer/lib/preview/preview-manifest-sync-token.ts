/** Monotonic IPC sync/clear token shared by all preview manifest writers. */
let previewManifestSyncToken = 0;

export function nextPreviewManifestSyncToken(): number {
  previewManifestSyncToken += 1;
  return previewManifestSyncToken;
}

export function currentPreviewManifestSyncToken(): number {
  return previewManifestSyncToken;
}
