import type { ProjectStore, StoreAction } from "@composer/song";
import {
  clearPendingPreviewAssets,
  takePendingPreviewAssetsForGeneration,
} from "@/lib/music/pending-preview-assets";
import { nextPreviewManifestSyncToken } from "@/lib/preview/preview-manifest-sync-token";

export type RejectPreviewResult = {
  cleanupFailures: string[];
};

export function requestClearPreviewManifest(): void {
  if (typeof globalThis.window?.composer?.projects?.clearPreviewManifest !== "function") {
    return;
  }
  void window.composer.projects
    .clearPreviewManifest(nextPreviewManifestSyncToken())
    .catch(() => {
      // Best-effort manifest clear.
    });
}

export function clearPreviewRegistryOnProjectLoad(): void {
  clearPendingPreviewAssets();
  requestClearPreviewManifest();
}

/** Commits what the chat has staged so far as one undo step, and keeps its audio files. */
export function commitStagedEdits(
  state: ProjectStore,
  dispatch: (action: StoreAction) => void,
): void {
  if (!state.preview) return;
  dispatch({ type: "APPLY_PREVIEW" });
  clearPendingPreviewAssets();
  requestClearPreviewManifest();
}

export async function rejectPreviewTransaction(
  dispatch: (action: StoreAction) => void,
  projectGeneration: number,
): Promise<RejectPreviewResult> {
  dispatch({ type: "REJECT_PREVIEW" });
  const stagedAssets = takePendingPreviewAssetsForGeneration(projectGeneration);
  const cleanupFailures: string[] = [];

  const manifestResult = await window.composer.projects
    .rejectPreviewManifest(projectGeneration)
    .catch(() => ({ deleted: [] as string[], failures: [] as string[] }));

  const deletedFromManifest = new Set(manifestResult.deleted);
  cleanupFailures.push(...manifestResult.failures);

  await Promise.allSettled(
    stagedAssets.map(async (asset) => {
      if (deletedFromManifest.has(asset.assetPath)) return;
      try {
        await window.composer.files.deleteStagedAsset(asset.assetPath, {
          projectGeneration: asset.projectGeneration,
        });
      } catch {
        cleanupFailures.push(asset.assetPath);
      }
    }),
  );

  requestClearPreviewManifest();

  return { cleanupFailures };
}

/** Renderer cleanup after main already rejected the preview manifest (avoid double delete). */
export function discardActivePreviewInRenderer(
  dispatch: (action: StoreAction) => void,
): void {
  dispatch({ type: "REJECT_PREVIEW" });
  clearPendingPreviewAssets();
  requestClearPreviewManifest();
}

export async function discardActivePreview(
  dispatch: (action: StoreAction) => void,
  projectGeneration: number,
  options: { manifestAlreadyRejected?: boolean } = {},
): Promise<RejectPreviewResult> {
  if (options.manifestAlreadyRejected) {
    discardActivePreviewInRenderer(dispatch);
    return { cleanupFailures: [] };
  }
  return rejectPreviewTransaction(dispatch, projectGeneration);
}
