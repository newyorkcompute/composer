import { useEffect, useLayoutEffect } from "react";

import { useComposerBusy } from "@/hooks/useComposerBusy";
import { useProjectStore } from "@/hooks/useProjectStore";
import {
  getPendingPreviewAssetsForGeneration,
  subscribePendingPreviewAssets,
} from "@/lib/music/pending-preview-assets";
import { commitStagedEdits } from "@/lib/preview/preview-actions";
import { nextPreviewManifestSyncToken } from "@/lib/preview/preview-manifest-sync-token";

const MANIFEST_SYNC_DEBOUNCE_MS = 300;

/** Lists the staged audio files on disk whenever they change. Returns a function that stops it. */
function keepManifestInSync(projectId: string, projectGeneration: number): () => void {
  let timeout: number | undefined;
  const syncManifest = () => {
    window.clearTimeout(timeout);
    timeout = window.setTimeout(() => {
      const token = nextPreviewManifestSyncToken();
      const assets = getPendingPreviewAssetsForGeneration(projectGeneration).map(
        (asset) => asset.assetPath,
      );
      const { projects } = window.composer;
      const synced =
        assets.length === 0
          ? projects.clearPreviewManifest(token)
          : projects.syncPreviewManifest({ projectId, projectGeneration, assets }, token);
      void synced.catch(() => undefined);
    }, MANIFEST_SYNC_DEBOUNCE_MS);
  };
  syncManifest();
  const unsubscribe = subscribePendingPreviewAssets(syncManifest);
  return () => {
    unsubscribe();
    window.clearTimeout(timeout);
  };
}

/**
 * Puts what the chat staged into the song once its turn ends, so that a request
 * with several parts is one undo step. Until then the staged audio files are
 * listed in a manifest, so that they can be cleaned up if Composer closes.
 */
export function useCommitStagedEdits(): void {
  const { store, dispatch, projectGeneration } = useProjectStore();
  const isComposerBusy = useComposerBusy();
  const projectId = store.committed.id;
  const isStaged = store.preview !== null;

  useLayoutEffect(() => {
    if (!isComposerBusy) commitStagedEdits(store, dispatch);
  }, [dispatch, isComposerBusy, store]);

  useEffect(() => {
    if (!isStaged) return;
    return keepManifestInSync(projectId, projectGeneration);
  }, [isStaged, projectGeneration, projectId]);
}
