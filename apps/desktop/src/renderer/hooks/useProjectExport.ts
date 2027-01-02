"use client";

import { useRef, useState } from "react";
import {
  createConfirm,
  type ConfirmAlertDialogPayload,
} from "@composer/ui/components/alert-dialog";
import { useNoticeToast, type Notice } from "@/hooks/useNoticeToast";
import { audioEngine } from "@/lib/audio/audio-engine";
import { pluginStandIns } from "@/lib/audio/plugins";
import {
  BounceCancelledError,
  summarizeBounceEffectWarnings,
  type BounceProgress,
} from "@/lib/audio/song-export";
import { isBounceActive, setBounceActive } from "@/lib/audio/bounce-lock";
import { isRecordActive } from "@/lib/audio/record-lock";
import { IS_MAC } from "@/lib/editor/is-mac";
import { MAX_SONG_BYTES, MAX_SONG_SECONDS, type PublishSongRequest } from "@composer/cloud/songs-contract";
import { musicCompaniesIn, songLoudness } from "@/lib/audio/song-details";
import { ipcErrorMessage } from "@/lib/ipc-error-message";
import { exportProjectMidi, projectHasExportableMidi } from "@/lib/midi/io";
import type { BarRange, Project } from "@composer/song";
import { arrangeBars } from "@composer/song/arrange-bars";
import { formatBars, formatBarsLabel } from "@composer/song/format-bars";
import { endAtLastClip } from "@composer/song/song-end";
import { assertExportSongSize, assertExportStemBatch } from "../../shared/import-limits";
import { SONG_FORMATS, type SongFormat } from "../../shared/song-formats";
import { usePlayback } from "./usePlayback";
import { useProjectContent } from "./useProjectStore";

/** Small enough to start at once on a phone, and hard to tell from the original. */
const WEBSITE_BITRATE = 192_000;

/** What someone fills in to publish a song. The rest comes from the song. */
export type PublishDetails = Omit<PublishSongRequest, "seconds" | "loudness" | "aiCompanies">;

/** Its `note` says what the song left out. A `problem` of null means that they stopped it. */
export type PublishResult = { url: string; note: string | null } | { problem: string | null };

export type ExportProgress = BounceProgress | { phase: "publishing" };

function bounceProgressLabel(progress: ExportProgress): string {
  if (progress.phase === "publishing") return "Publishing song…";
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

/** Files with only some bars say so, and don't replace those of the whole song. */
function exportName(name: string, bars: BarRange | undefined): string {
  return bars ? `${name} ${formatBars(bars).replace("–", "-")}` : name;
}

function onlyBars(project: Project, bars: BarRange): Project {
  // The song's last bar would bring along the clips hidden after it, so there is one more here.
  const withBarAfter = { ...project, lengthBars: project.lengthBars + 1 };
  return arrangeBars(withBarAfter, { type: "arrangeBars", pieces: [bars], idSeed: "export" });
}

/** Saving fails with advice from the main process. A failed render has none to give. */
function exportFailedNotice(what: string, error: unknown): Notice {
  const advice = ipcErrorMessage(error) ?? "Try again. If it keeps failing, restart Composer.";
  return { kind: "error", message: `${what} ${advice}` };
}

function exportedNotice(message: string): Notice {
  return {
    kind: "success",
    message,
    action: {
      label: IS_MAC ? "Show in Finder" : "Show in folder",
      onAction: () => void window.composer.files.showLastExport(),
    },
  };
}

/** Large, and most sessions never need it. */
const loadEncoder = () => import("@/lib/audio/encode-song");

function throwIfExportAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new BounceCancelledError();
}

export function useProjectExport(): {
  /** Each exports the whole song, unless it gets some bars. */
  exportSong: (format: SongFormat, bars?: BarRange) => Promise<void>;
  exportStems: (bars?: BarRange) => Promise<void>;
  exportMidi: (bars?: BarRange) => Promise<void>;
  /** Leaves it to the caller to show how it went. */
  publishSong: (details: PublishDetails) => Promise<PublishResult>;
  showExportNotice: (notice: Notice) => void;
  bounceProgress: ExportProgress | null;
  /** Undefined while nothing can be stopped. */
  cancelBounce: (() => void) | undefined;
  isBouncing: boolean;
  canExportMidi: boolean;
  bounceProgressText: string;
  exportConfirmController: ReturnType<
    typeof createConfirm<ConfirmAlertDialogPayload>
  >["controller"];
} {
  const { store } = useProjectContent();
  const { isPlaying, stop } = usePlayback();
  const [bounceProgress, setBounceProgress] = useState<ExportProgress | null>(null);
  const [exportNotice, setExportNotice] = useState<Notice | null>(null);
  useNoticeToast("export", exportNotice, setExportNotice);
  const [confirmExport] = useState(() =>
    createConfirm<ConfirmAlertDialogPayload>(),
  );
  const bounceAbortRef = useRef<AbortController | null>(null);
  const isBouncing = bounceProgress !== null;
  const canExportMidi = projectHasExportableMidi(store.committed);
  const bounceProgressText = bounceProgress ? bounceProgressLabel(bounceProgress) : "";

  const exportMidi = async (bars?: BarRange) => {
    if (!canExportMidi) return;
    setExportNotice(null);

    try {
      const project = bars ? onlyBars(store.committed, bars) : store.committed;
      if (bars && !projectHasExportableMidi(project)) {
        setExportNotice({ kind: "error", message: `There are no MIDI notes in ${formatBars(bars)}.` });
        return;
      }
      const buffer = exportProjectMidi(project);
      const saved = await window.composer.files.exportMidi(
        `${suggestedExportStem(exportName(project.name, bars))}.mid`,
        new Uint8Array(buffer),
      );
      if (saved) {
        setExportNotice(exportedNotice("MIDI tracks exported."));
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
      onProgress: (progress: ExportProgress) => void;
    }) => Promise<void>,
    onFailed: (notice: Notice) => void = setExportNotice,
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
        onFailed(exportFailedNotice(failedMessage, error));
      }
    } finally {
      bounceAbortRef.current = null;
      setBounceActive(false);
      setBounceProgress(null);
    }
  };

  /** Asks before saving a render that left something out. */
  const confirmProblems = async (
    /** Such as "Save MP3". */
    action: string,
    missingAssetCount: number,
    effectWarnings: Parameters<typeof summarizeBounceEffectWarnings>[0],
    channels: Parameters<typeof summarizeBounceEffectWarnings>[1],
  ): Promise<boolean> => {
    const confirmLabel = `${action} anyway`;
    if (missingAssetCount > 0) {
      const proceed = await confirmExport({
        title: `${action} with missing audio assets?`,
        description: `${missingAssetCount} audio asset${missingAssetCount === 1 ? " was" : "s were"} missing and skipped in this bounce. ${confirmLabel}?`,
        confirmLabel,
      });
      if (!proceed) return false;
    }
    if (effectWarnings.length === 0) return true;
    return confirmExport({
      title: `${action} with bypassed effects?`,
      description: summarizeBounceEffectWarnings(effectWarnings, channels),
      confirmLabel,
    });
  };

  /** The song as a WAV, or null if the person didn't want it with something left out. */
  const renderSong = async (
    action: string,
    options: { signal: AbortSignal; onProgress: (progress: BounceProgress) => void; bars?: BarRange },
  ) => {
    const { tracks, groups, sharedEffects } = store.committed;
    const result = await audioEngine.exportSong(endAtLastClip(store.committed), options);
    throwIfExportAborted(options.signal);
    const proceed = await confirmProblems(action, result.missingAssets.length, result.effectWarnings, [
      ...tracks,
      ...groups,
      ...sharedEffects,
    ]);
    throwIfExportAborted(options.signal);
    return proceed ? result : null;
  };

  const exportSong = (format: SongFormat, bars?: BarRange) => {
    const { label } = SONG_FORMATS[format];
    const what = bars ? formatBars(bars) : "the song";
    return runBounce(`Couldn’t export ${what} as ${label}.`, async (options) => {
      const name = exportName(store.committed.name, bars);
      const result = await renderSong(`Save ${label}`, { ...options, bars });
      if (!result) return;

      let data = result.wav;
      if (format !== "wav") {
        const { encodeSong } = await loadEncoder();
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
        setExportNotice(exportedNotice(exportedMessage(`${bars ? formatBarsLabel(bars) : "Song"} exported as ${label}.`)));
      }
    });
  };

  const publishSong = async (details: PublishDetails) => {
    let outcome: PublishResult = { problem: null };
    const refuseTooLong = () => {
      outcome = { problem: "Couldn’t publish the song. It can be up to 20 minutes long." };
    };
    const publish: Parameters<typeof runBounce>[1] = async (options) => {
      const project = store.committed;
      const result = await renderSong("Publish song", {
        ...options,
        // It makes a WAV first. Only the MP3 counts as encoding here.
        onProgress: (progress) =>
          options.onProgress(progress.phase === "encoding" ? { phase: "rendering", progress: 1 } : progress),
      });
      if (!result) return;
      if (result.durationSeconds > MAX_SONG_SECONDS) return refuseTooLong();

      const { encodeSong } = await loadEncoder();
      const mp3 = await encodeSong(result.wav, "mp3", {
        title: details.title,
        signal: options.signal,
        bitrate: WEBSITE_BITRATE,
        onProgress: (progress) => options.onProgress({ phase: "encoding", progress }),
      });
      throwIfExportAborted(options.signal);
      if (mp3.byteLength > MAX_SONG_BYTES) return refuseTooLong();

      options.onProgress({ phase: "publishing" });
      const url = await window.composer.songs.publish(
        {
          ...details,
          seconds: result.durationSeconds,
          loudness: songLoudness(result.wav),
          aiCompanies: musicCompaniesIn(project),
        },
        mp3,
      );
      outcome = { url, note: pluginStandIns(project) };
    };
    await runBounce("Couldn’t publish the song.", publish, ({ message }) => {
      outcome = { problem: message };
    });
    return outcome;
  };

  const exportStems = (bars?: BarRange) =>
    runBounce("Couldn’t export track stems.", async (options) => {
      const { name, tracks, groups } = store.committed;
      const stems = await audioEngine.exportStems(
        { ...endAtLastClip(store.committed), name: exportName(name, bars) },
        { ...options, bars },
      );
      throwIfExportAborted(options.signal);

      if (stems.length === 0) {
        setExportNotice({
          kind: "error",
          message: bars
            ? `No track plays in ${formatBars(bars)}.`
            : "There is nothing to export yet. Add a clip to a track first.",
        });
        return;
      }

      const proceed = await confirmProblems(
        "Save stems",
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
        const done = `${exports.length} ${exports.length === 1 ? "stem" : "stems"} exported.`;
        setExportNotice(exportedNotice(exportedMessage(done)));
      }
    });

  return {
    exportSong,
    exportStems,
    exportMidi,
    publishSong,
    showExportNotice: setExportNotice,
    bounceProgress,
    cancelBounce: bounceProgress?.phase === "publishing" ? undefined : cancelBounce,
    isBouncing,
    canExportMidi,
    bounceProgressText,
    exportConfirmController: confirmExport.controller,
  };
}
