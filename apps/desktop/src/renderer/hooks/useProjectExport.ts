"use client";

import { useEffect, useRef, useState } from "react";
import {
  createConfirm,
  type ConfirmAlertDialogPayload,
} from "@/components/ui/alert-dialog";
import { audioEngine } from "@/lib/audio/audio-engine";
import { pluginStandIns } from "@/lib/audio/plugins";
import {
  BounceCancelledError,
  summarizeBounceEffectWarnings,
  dedupeBounceEffectWarnings,
  type BounceProgress,
} from "@/lib/audio/song-export";
import { isBounceActive, setBounceActive } from "@/lib/audio/bounce-lock";
import { isRecordActive } from "@/lib/audio/record-lock";
import { ipcErrorMessage } from "@/lib/ipc-error-message";
import { exportProjectMidi, projectHasExportableMidi } from "@/lib/midi/io";
import { endAtLastClip } from "@composer/song/song-end";
import { assertExportStemBatch, assertExportWavSize } from "../../shared/import-limits";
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
  return "Encoding WAV…";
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
  exportWav: () => Promise<void>;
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

  /** Exports go through the browser's engine, which can't play plugins. */
  const exportedMessage = (done: string) => {
    const standIns = pluginStandIns(store.committed);
    return standIns ? `${done} Exports can’t use plugins yet. ${standIns}` : done;
  };

  const cancelBounce = () => {
    bounceAbortRef.current?.abort();
    confirmExport.controller.close({ reason: "imperative" });
  };

  const exportWav = async () => {
    if (isBounceActive() || isRecordActive() || bounceAbortRef.current) return;

    setExportNotice(null);
    if (isPlaying) stop();

    const controller = new AbortController();
    bounceAbortRef.current = controller;
    setBounceActive(true);
    setBounceProgress({ phase: "loading", progress: 0, missingAssets: [] });

    try {
      const result = await audioEngine.exportSong(endAtLastClip(store.committed), {
        signal: controller.signal,
        onProgress: setBounceProgress,
      });

      throwIfExportAborted(controller.signal);

      if (result.missingAssets.length > 0) {
        const skipped = result.missingAssets.length;
        const proceed = await confirmExport({
          title: "Save WAV with missing audio assets?",
          description: `${skipped} audio asset${skipped === 1 ? " was" : "s were"} missing and skipped in this bounce. Save the WAV anyway?`,
          confirmLabel: "Save WAV anyway",
        });
        if (!proceed) return;
      }

      if (result.effectWarnings.length > 0) {
        const proceed = await confirmExport({
          title: "Save WAV with bypassed effects?",
          description: summarizeBounceEffectWarnings(
            result.effectWarnings,
            [
              ...store.committed.tracks,
              ...store.committed.groups,
              ...store.committed.sharedEffects,
            ],
          ),
          confirmLabel: "Save WAV anyway",
        });
        if (!proceed) return;
      }

      throwIfExportAborted(controller.signal);
      assertExportWavSize(result.wav.byteLength);

      const saved = await window.composer.files.exportWav(
        `${suggestedExportStem(store.committed.name)}.wav`,
        result.wav,
      );
      if (saved) {
        setExportNotice({ kind: "success", message: exportedMessage("Song exported as WAV.") });
      }
    } catch (error) {
      if (!(error instanceof BounceCancelledError)) {
        console.error("WAV bounce failed", error);
        setExportNotice(exportFailedNotice("Couldn’t export the song as WAV.", error));
      }
    } finally {
      bounceAbortRef.current = null;
      setBounceActive(false);
      setBounceProgress(null);
    }
  };

  const exportStems = async () => {
    if (isBounceActive() || isRecordActive() || bounceAbortRef.current) return;

    setExportNotice(null);
    if (isPlaying) stop();

    const controller = new AbortController();
    bounceAbortRef.current = controller;
    setBounceActive(true);
    setBounceProgress({ phase: "loading", progress: 0, missingAssets: [] });

    try {
      const stems = await audioEngine.exportStems(endAtLastClip(store.committed), {
        signal: controller.signal,
        onProgress: setBounceProgress,
      });

      throwIfExportAborted(controller.signal);

      if (stems.length === 0) {
        setExportNotice({
          kind: "error",
          message: "There is nothing to export yet. Add a clip to a track first.",
        });
        return;
      }

      const missingAssets = [
        ...new Set(stems.flatMap((stem) => stem.missingAssets)),
      ];
      if (missingAssets.length > 0) {
        const skipped = missingAssets.length;
        const proceed = await confirmExport({
          title: "Save stems with missing audio assets?",
          description: `${skipped} audio asset${skipped === 1 ? " was" : "s were"} missing and skipped in this bounce. Save the stems anyway?`,
          confirmLabel: "Save stems anyway",
        });
        if (!proceed) return;
      }

      const effectWarnings = dedupeBounceEffectWarnings(
        stems.flatMap((stem) => stem.effectWarnings),
      );
      if (effectWarnings.length > 0) {
        const proceed = await confirmExport({
          title: "Save stems with bypassed effects?",
          description: summarizeBounceEffectWarnings(
            effectWarnings,
            [...store.committed.tracks, ...store.committed.groups],
          ),
          confirmLabel: "Save stems anyway",
        });
        if (!proceed) return;
      }

      throwIfExportAborted(controller.signal);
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
    } catch (error) {
      if (!(error instanceof BounceCancelledError)) {
        console.error("Stem bounce failed", error);
        setExportNotice(exportFailedNotice("Couldn’t export track stems.", error));
      }
    } finally {
      bounceAbortRef.current = null;
      setBounceActive(false);
      setBounceProgress(null);
    }
  };

  return {
    exportWav,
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
