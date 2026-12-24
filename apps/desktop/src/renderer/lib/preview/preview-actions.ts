import { commitPreviewWhenAllowed } from "@composer/song/preview-apply";
import type { ProjectStore, StoreAction } from "@composer/song";
import {
  clearPendingPreviewAssets,
  takePendingPreviewAssetsForGeneration,
} from "@/lib/music/pending-preview-assets";
import { nextPreviewManifestSyncToken } from "@/lib/preview/preview-manifest-sync-token";

export type PreviewActionError = {
  kind: "apply-preflight" | "reject-cleanup";
  message: string;
};

export type RejectPreviewResult = {
  cleanupFailures: string[];
};

export function requestClearPreviewManifest(): void {
  if (typeof window.composer?.projects?.clearPreviewManifest !== "function") {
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

export function applyPreviewTransaction(
  state: ProjectStore,
  dispatch: (action: StoreAction) => void,
): boolean {
  return commitPreviewWhenAllowed(state, dispatch, () => {
    clearPendingPreviewAssets();
    requestClearPreviewManifest();
  });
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

export function buildApplyPreflightError(): PreviewActionError {
  return {
    kind: "apply-preflight",
    message:
      "Cannot apply this preview because timeline sections conflict with the committed project. Reject the preview or resolve the section overlap in Composer.",
  };
}

export function buildRejectCleanupError(
  failures: readonly string[],
): PreviewActionError {
  return {
    kind: "reject-cleanup",
    message:
      failures.length === 1
        ? `Preview was rejected, but one staged file could not be deleted (${failures[0]}).`
        : `Preview was rejected, but ${failures.length} staged files could not be deleted.`,
  };
}
