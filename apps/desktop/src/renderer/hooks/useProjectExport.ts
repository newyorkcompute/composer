"use client";

import { useEffect, useRef, useState } from "react";
import {
  createConfirm,
  type ConfirmAlertDialogPayload,
} from "@composer/ui/components/alert-dialog";
import { audioEngine } from "@/lib/audio/audio-engine";
import { pluginStandIns } from "@/lib/audio/plugins";
import {
  BounceCancelledError,
  summarizeBounceEffectWarnings,
  type BounceProgress,
} from "@/lib/audio/song-export";
import { isBounceActive, setBounceActive } from "@/lib/audio/bounce-lock";
import { isRecordActive } from "@/lib/audio/record-lock";
import { ipcErrorMessage } from "@/lib/ipc-error-message";
import { exportProjectMidi, projectHasExportableMidi } from "@/lib/midi/io";
import { endAtLastClip } from "@composer/song/song-end";
import { assertExportSongSize, assertExportStemBatch } from "../../shared/import-limits";
import { SONG_FORMATS, type SongFormat } from "../../shared/song-formats";
import { usePlayback } from "./usePlayback";
import { useProjectContent } from "./useProjectStore";

export type ExportNotice = {
  kind: "success" | "error";
  message: string;
};

function bounceProgressLabel(progress: BounceProgress): string {
  const percent = Math.round(progress.progress * 100);
  if (
    progress.trackIndex !== undefined &&
    progress.trackCount !== undefined &&
    progress.trackName
  ) {
    if (progress.phase === "loading") {
      return `Loading assets ${percent}% (stem ${progress.trackIndex}/${progress.trackCount})`;
    }
    if (progress.phase === "rendering") {
      return `Rendering stems (${progress.trackIndex}/${progress.trackCount}): ${progress.trackName}`;
    }
    return `Encoding stems (${progress.trackIndex}/${progress.trackCount}): ${progress.trackName}`;
  }
  if (progress.phase === "loading") return `Loading assets ${percent}%`;
  if (progress.phase === "rendering") return "Rendering audio…";
  return `Encoding song ${percent}%`;
}

function suggestedExportStem(name: string): string {
  return name.replace(/\s+/g, "-").toLowerCase();
}

/** Saving fails with advice from the main process. A failed render has none to give. */
function exportFailedNotice(what: string, error: unknown): ExportNotice {
  const advice = ipcErrorMessage(error) ?? "Try again. If it keeps failing, restart Composer.";
  return { kind: "error", message: `${what} ${advice}` };
}

function throwIfExportAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new BounceCancelledError();
}

export function useProjectExport(): {
  exportSong: (format: SongFormat) => Promise<void>;
  exportStems: () => Promise<void>;
  exportMidi: () => Promise<void>;
  bounceProgress: BounceProgress | null;
  cancelBounce: () => void;
  exportNotice: ExportNotice | null;
  isBouncing: boolean;
  canExportMidi: boolean;
  bounceProgressText: string;
  exportConfirmController: ReturnType<
    typeof createConfirm<ConfirmAlertDialogPayload>
  >["controller"];
} {
  const { store } = useProjectContent();
  const { isPlaying, stop } = usePlayback();
  const [bounceProgress, setBounceProgress] = useState<BounceProgress | null>(null);
  const [exportNotice, setExportNotice] = useState<ExportNotice | null>(null);
  const [confirmExport] = useState(() =>
    createConfirm<ConfirmAlertDialogPayload>(),
  );
  const bounceAbortRef = useRef<AbortController | null>(null);
  const isBouncing = bounceProgress !== null;
  const canExportMidi = projectHasExportableMidi(store.committed);
  const bounceProgressText = bounceProgress ? bounceProgressLabel(bounceProgress) : "";

  useEffect(() => {
    if (!exportNotice) return;
    const visibleMs = exportNotice.kind === "error" ? 12_000 : 5000;
    const timeout = window.setTimeout(() => setExportNotice(null), visibleMs);
    return () => window.clearTimeout(timeout);
  }, [exportNotice]);

  const exportMidi = async () => {
    if (!canExportMidi) return;
    setExportNotice(null);

    try {
      const buffer = exportProjectMidi(store.committed);
      const saved = await window.composer.files.exportMidi(
        `${suggestedExportStem(store.committed.name)}.mid`,
        new Uint8Array(buffer),
      );
      if (saved) {
        setExportNotice({ kind: "success", message: "MIDI tracks exported." });
      }
    } catch (error) {
      console.error("MIDI export failed", error);
      setExportNotice(exportFailedNotice("Couldn’t export MIDI.", error));
    }
  };

  const exportedMessage = (done: string) => {
    const standIns = pluginStandIns(store.committed);
    return standIns ? `${done} ${standIns}` : done;
  };

  const cancelBounce = () => {
    bounceAbortRef.current?.abort();
    confirmExport.controller.close({ reason: "imperative" });
  };

  /** Shows progress while a render runs, and says when it fails. */
  const runBounce = async (
    failedMessage: string,
    bounce: (options: {
      signal: AbortSignal;
      onProgress: (progress: BounceProgress) => void;
    }) => Promise<void>,
  ) => {
    if (isBounceActive() || isRecordActive() || bounceAbortRef.current) return;

    setExportNotice(null);
    if (isPlaying) stop();

    const controller = new AbortController();
    bounceAbortRef.current = controller;
    setBounceActive(true);
    setBounceProgress({ phase: "loading", progress: 0 });

    try {
      await bounce({ signal: controller.signal, onProgress: setBounceProgress });
    } catch (error) {
      if (!(error instanceof BounceCancelledError)) {
        console.error(failedMessage, error);
        setExportNotice(exportFailedNotice(failedMessage, error));
      }
    } finally {
      bounceAbortRef.current = null;
      setBounceActive(false);
      setBounceProgress(null);
    }
  };

  /** Asks before saving a render that left something out. */
  const confirmProblems = async (
    what: string,
    missingAssetCount: number,
    effectWarnings: Parameters<typeof summarizeBounceEffectWarnings>[0],
    channels: Parameters<typeof summarizeBounceEffectWarnings>[1],
  ): Promise<boolean> => {
    const confirmLabel = `Save ${what} anyway`;
    if (missingAssetCount > 0) {
      const proceed = await confirmExport({
        title: `Save ${what} with missing audio assets?`,
        description: `${missingAssetCount} audio asset${missingAssetCount === 1 ? " was" : "s were"} missing and skipped in this bounce. Save the ${what} anyway?`,
        confirmLabel,
      });
      if (!proceed) return false;
    }
    if (effectWarnings.length === 0) return true;
    return confirmExport({
      title: `Save ${what} with bypassed effects?`,
      description: summarizeBounceEffectWarnings(effectWarnings, channels),
      confirmLabel,
    });
  };

  const exportSong = (format: SongFormat) => {
    const { label } = SONG_FORMATS[format];
    return runBounce(`Couldn’t export the song as ${label}.`, async (options) => {
      const { tracks, groups, sharedEffects, name } = store.committed;
      const result = await audioEngine.exportSong(endAtLastClip(store.committed), options);
      throwIfExportAborted(options.signal);

      const proceed = await confirmProblems(
        label,
        result.missingAssets.length,
        result.effectWarnings,
        [...tracks, ...groups, ...sharedEffects],
      );
      if (!proceed) return;

      throwIfExportAborted(options.signal);
      let data = result.wav;
      if (format !== "wav") {
        // Large, and most sessions never need it.
        const { encodeSong } = await import("@/lib/audio/encode-song");
        data = await encodeSong(result.wav, format, {
          title: name,
          signal: options.signal,
          onProgress: (progress) => options.onProgress({ phase: "encoding", progress }),
        });
        throwIfExportAborted(options.signal);
      }
      assertExportSongSize(data.byteLength);

      const saved = await window.composer.files.exportSong(
        `${suggestedExportStem(name)}.${format}`,
        format,
        data,
      );
      if (saved) {
        setExportNotice({
          kind: "success",
          message: exportedMessage(`Song exported as ${label}.`),
        });
      }
    });
  };

  const exportStems = () =>
    runBounce("Couldn’t export track stems.", async (options) => {
      const { tracks, groups } = store.committed;
      const stems = await audioEngine.exportStems(endAtLastClip(store.committed), options);
      throwIfExportAborted(options.signal);

      if (stems.length === 0) {
        setExportNotice({
          kind: "error",
          message: "There is nothing to export yet. Add a clip to a track first.",
        });
        return;
      }

      const proceed = await confirmProblems(
        "stems",
        new Set(stems.flatMap((stem) => stem.missingAssets)).size,
        stems.flatMap((stem) => stem.effectWarnings),
        [...tracks, ...groups],
      );
      if (!proceed) return;

      throwIfExportAborted(options.signal);
      const exports = stems.map((stem) => ({
        fileName: stem.fileName,
        data: stem.wav,
      }));
      assertExportStemBatch(exports);

      const saved = await window.composer.files.exportWavStems(exports);
      if (saved) {
        setExportNotice({
          kind: "success",
          message: exportedMessage(
            `${exports.length} ${exports.length === 1 ? "stem" : "stems"} exported.`,
          ),
        });
      }
    });

  return {
    exportSong,
    exportStems,
    exportMidi,
    bounceProgress,
    cancelBounce,
    exportNotice,
    isBouncing,
    canExportMidi,
    bounceProgressText,
    exportConfirmController: confirmExport.controller,
  };
}
