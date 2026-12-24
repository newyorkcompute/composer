"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import {
  getPendingPreviewAssetsForGeneration,
  subscribePendingPreviewAssets,
} from "@/lib/music/pending-preview-assets";
import { subscribeComposerChatBusy, getComposerChatBusy } from "@/lib/preview/composer-chat-activity";
import {
  applyPreviewTransaction,
  buildApplyPreflightError,
  buildRejectCleanupError,
  rejectPreviewTransaction,
  type PreviewActionError,
} from "@/lib/preview/preview-actions";
import { nextPreviewManifestSyncToken } from "@/lib/preview/preview-manifest-sync-token";
import { shouldAutoApplyAudio } from "@composer/song/preview-apply";
import { useProjectStore } from "@/hooks/useProjectStore";

const MANIFEST_SYNC_DEBOUNCE_MS = 300;

export interface PreviewActionsContextValue {
  applyPreview(): void;
  rejectPreview(): Promise<void>;
  applyError: PreviewActionError | null;
  rejectError: PreviewActionError | null;
  clearActionErrors(): void;
  isRejecting: boolean;
  isComposerBusy: boolean;
  controlsDisabled: boolean;
}

const PreviewActionsContext = createContext<PreviewActionsContextValue | null>(
  null,
);

export function PreviewActionsProvider({ children }: { children: ReactNode }) {
  const { store, dispatch, projectGeneration } = useProjectStore();
  const storeRef = useRef(store);
  const generationRef = useRef(projectGeneration);
  const [applyError, setApplyError] = useState<PreviewActionError | null>(null);
  const [rejectError, setRejectError] = useState<PreviewActionError | null>(null);
  const [isRejecting, setIsRejecting] = useState(false);
  const [isComposerBusy, setIsComposerBusy] = useState(getComposerChatBusy);
  const manifestSyncTimeoutRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    storeRef.current = store;
  });
  useLayoutEffect(() => {
    generationRef.current = projectGeneration;
  }, [projectGeneration]);

  useEffect(() => subscribeComposerChatBusy(() => {
    setIsComposerBusy(getComposerChatBusy());
  }), []);

  const clearActionErrors = useCallback(() => {
    setApplyError(null);
    setRejectError(null);
  }, []);

  const previewKey = store.preview
    ? `${store.preview.activeTakeId}:${store.preview.takes.length}`
    : null;
  const [errorsPreviewKey, setErrorsPreviewKey] = useState(previewKey);
  if (previewKey !== errorsPreviewKey) {
    setErrorsPreviewKey(previewKey);
    clearActionErrors();
  }

  const syncManifest = useCallback(() => {
    if (manifestSyncTimeoutRef.current !== null) {
      window.clearTimeout(manifestSyncTimeoutRef.current);
    }
    manifestSyncTimeoutRef.current = window.setTimeout(() => {
      manifestSyncTimeoutRef.current = null;
      const token = nextPreviewManifestSyncToken();
      const generation = generationRef.current;
      const assets = getPendingPreviewAssetsForGeneration(generation).map(
        (asset) => asset.assetPath,
      );
      if (assets.length === 0) {
        void window.composer.projects
          .clearPreviewManifest(token)
          .catch(() => undefined);
        return;
      }
      void window.composer.projects
        .syncPreviewManifest(
          {
            projectId: storeRef.current.committed.id,
            projectGeneration: generation,
            assets,
          },
          token,
        )
        .catch(() => undefined);
    }, MANIFEST_SYNC_DEBOUNCE_MS);
  }, []);

  useEffect(() => subscribePendingPreviewAssets(syncManifest), [syncManifest]);

  useEffect(() => {
    if (!store.preview) {
      if (manifestSyncTimeoutRef.current !== null) {
        window.clearTimeout(manifestSyncTimeoutRef.current);
        manifestSyncTimeoutRef.current = null;
      }
      return;
    }
    syncManifest();
  }, [store.preview, store.committed.id, projectGeneration, syncManifest]);

  useEffect(
    () => () => {
      if (manifestSyncTimeoutRef.current !== null) {
        window.clearTimeout(manifestSyncTimeoutRef.current);
      }
    },
    [],
  );

  const applyPreview = useCallback(() => {
    setApplyError(null);
    const applied = applyPreviewTransaction(storeRef.current, dispatch);
    if (!applied) {
      setApplyError(buildApplyPreflightError());
    }
  }, [dispatch]);

  // A chat turn can append more tracks. Only commit once its final scope is known.
  const autoApply = shouldAutoApplyAudio(store);
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- applies the preview to the project, and only keeps an error if that fails
    if (autoApply && !isComposerBusy && !isRejecting) applyPreview();
  }, [autoApply, isComposerBusy, isRejecting, applyPreview]);

  const rejectPreview = useCallback(async () => {
    setRejectError(null);
    setIsRejecting(true);
    try {
      const result = await rejectPreviewTransaction(
        dispatch,
        generationRef.current,
      );
      if (result.cleanupFailures.length > 0) {
        setRejectError(buildRejectCleanupError(result.cleanupFailures));
      }
    } finally {
      setIsRejecting(false);
    }
  }, [dispatch]);

  const controlsDisabled = isComposerBusy || isRejecting;

  const value = useMemo<PreviewActionsContextValue>(
    () => ({
      applyPreview,
      rejectPreview,
      applyError,
      rejectError,
      clearActionErrors,
      isRejecting,
      isComposerBusy,
      controlsDisabled,
    }),
    [
      applyPreview,
      rejectPreview,
      applyError,
      rejectError,
      clearActionErrors,
      isRejecting,
      isComposerBusy,
      controlsDisabled,
    ],
  );

  return (
    <PreviewActionsContext.Provider value={value}>
      {children}
    </PreviewActionsContext.Provider>
  );
}

export function usePreviewActions(): PreviewActionsContextValue {
  const ctx = useContext(PreviewActionsContext);
  if (!ctx) {
    throw new Error("usePreviewActions must be used within PreviewActionsProvider");
  }
  return ctx;
}
