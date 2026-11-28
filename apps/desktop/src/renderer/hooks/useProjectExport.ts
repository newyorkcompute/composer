"use client";

import { useEffect, useRef, useState } from "react";
import {
  createConfirm,
  type ConfirmAlertDialogPayload,
} from "@/components/ui/alert-dialog";
import {
  BounceCancelledError,
  bounceProjectStemsToWav,
  bounceProjectToWav,
  summarizeBounceEffectWarnings,
  dedupeBounceEffectWarnings,
  type BounceProgress,
} from "@/lib/audio/bounce-engine";
import { isBounceActive, setBounceActive } from "@/lib/audio/bounce-lock";
import { isRecordActive } from "@/lib/audio/record-lock";
import { exportProjectMidi, projectHasExportableMidi } from "@/lib/midi/io";
import {
  exportProjectMusicXml,
  projectHasExportableMusicXml,
} from "@/lib/score/musicxml";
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

function throwIfExportAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new BounceCancelledError();
}

export function useProjectExport(): {
  exportWav: () => Promise<void>;
  exportStems: () => Promise<void>;
  exportMidi: () => Promise<void>;
  exportMusicXml: () => Promise<void>;
  bounceProgress: BounceProgress | null;
  cancelBounce: () => void;
  exportNotice: ExportNotice | null;
  isBouncing: boolean;
  canExportMidi: boolean;
  canExportMusicXml: boolean;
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
  const canExportMusicXml = projectHasExportableMusicXml(store.committed);
  const bounceProgressText = bounceProgress ? bounceProgressLabel(bounceProgress) : "";

  useEffect(() => {
    if (!exportNotice) return;
    const timeout = window.setTimeout(() => setExportNotice(null), 5000);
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
      setExportNotice({ kind: "error", message: "Couldn’t export MIDI." });
    }
  };

  const exportMusicXml = async () => {
    if (!canExportMusicXml) return;
    setExportNotice(null);

    try {
      const xml = exportProjectMusicXml(store.committed);
      const saved = await window.composer.files.exportMusicXml(
        `${suggestedExportStem(store.committed.name)}.musicxml`,
        new TextEncoder().encode(xml),
      );
      if (saved) {
        setExportNotice({ kind: "success", message: "MusicXML exported." });
      }
    } catch (error) {
      console.error("MusicXML export failed", error);
      setExportNotice({ kind: "error", message: "Couldn’t export MusicXML." });
    }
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
      const result = await bounceProjectToWav(store.committed, {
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
            store.committed.tracks,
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
        setExportNotice({ kind: "success", message: "Song exported as WAV." });
      }
    } catch (error) {
      if (!(error instanceof BounceCancelledError)) {
        console.error("WAV bounce failed", error);
        setExportNotice({ kind: "error", message: "Couldn’t export the song as WAV." });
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
      const stems = await bounceProjectStemsToWav(store.committed, {
        signal: controller.signal,
        onProgress: setBounceProgress,
      });

      throwIfExportAborted(controller.signal);

      if (stems.length === 0) {
        setExportNotice({
          kind: "error",
          message: "No tracks contain content to export as stems.",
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
            store.committed.tracks,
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
          message: `${exports.length} ${exports.length === 1 ? "stem" : "stems"} exported.`,
        });
      }
    } catch (error) {
      if (!(error instanceof BounceCancelledError)) {
        console.error("Stem bounce failed", error);
        setExportNotice({ kind: "error", message: "Couldn’t export track stems." });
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
    exportMusicXml,
    bounceProgress,
    cancelBounce,
    exportNotice,
    isBouncing,
    canExportMidi,
    canExportMusicXml,
    bounceProgressText,
    exportConfirmController: confirmExport.controller,
  };
}
