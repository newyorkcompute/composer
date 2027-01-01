"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  FolderPlus,
  Pause,
  Play,
  RefreshCw,
  Search,
  Volume2,
} from "lucide-react";

import { errorMessage } from "@/lib/ipc-error-message";
import { Button } from "@composer/ui/components/button";
import { EditorChoices, LoopList } from "@/components/ui/editor-chrome";
import { Input } from "@composer/ui/components/input";
import { Slider } from "@composer/ui/components/slider";
import { getPreviewVolume, rememberPreviewVolume } from "@/lib/audio/preview-volume";
import { samplePreviewPlayer } from "@/lib/audio/sample-preview";
import { loadPreviewPeaks } from "@/lib/audio/sample-preview-waveform";
import { useGeneratedSamples } from "@/hooks/useGeneratedSamples";
import { useSampleLibraryScan } from "@/hooks/useSampleLibraryScan";
import {
  buildSampleTree,
  describeGeneratedSample,
  describeSamplePreview,
  filterSampleLibraryEntries,
  formatPreviewClock,
  LIBRARY_SAMPLE_MIME,
  SAMPLE_LIBRARY_INSTRUMENT_TAGS,
  sampleFolderName,
  type SampleLibraryEntry,
  type SampleLibraryInstrumentTag,
  type SampleLibraryKind,
  type SampleLibraryRoot,
  type SampleLibraryScanProgress,
} from "../../../shared/sample-library";
import {
  SampleFolderTree,
  SampleRows,
  useFolderDisclosure,
  type SampleTreeRoot,
} from "./SampleFolderTree";
import type { SampleRowActions } from "./SampleTree";
import { BrowserEmptyState } from "./BrowserEmptyState";
import { SamplePreviewWaveform } from "./SamplePreviewWaveform";

/** `all`, `generated`, or a kind or instrument to filter by. */
type BrowserSelection = "all" | "generated" | SampleLibraryKind | SampleLibraryInstrumentTag;

/** Stands in for a path in the tree. Real folders have absolute paths. */
const GENERATED_ROOT = "generated";

const FILTERS: readonly { value: BrowserSelection; label: string }[] = [
  { value: "all", label: "All" },
  { value: "generated", label: "Generated" },
  { value: "loop", label: "Loops" },
  { value: "one-shot", label: "One-shots" },
  ...SAMPLE_LIBRARY_INSTRUMENT_TAGS.map((tag) => ({ value: tag, label: tag })),
];

function filtersFor(selection: BrowserSelection): {
  instrument: SampleLibraryInstrumentTag | "All";
  kind?: SampleLibraryKind;
} {
  switch (selection) {
    case "all":
    case "generated":
      return { instrument: "All" };
    case "loop":
    case "one-shot":
      return { instrument: "All", kind: selection };
    default:
      return { instrument: selection };
  }
}

/** Scanned files, with the details of those that Composer generated, by any folder they are in. */
function withGeneratedDetails(
  entries: SampleLibraryEntry[],
  generated: SampleLibraryEntry[],
): SampleLibraryEntry[] {
  const generatedById = new Map(generated.map((entry) => [entry.id, entry]));
  return entries.map((entry) => {
    const made = generatedById.get(entry.id);
    return made ? { ...entry, name: made.name, tags: made.tags, generated: made.generated } : entry;
  });
}

/** The added folders, then what Composer generated outside of them. */
function sampleTreeRoots(
  roots: SampleLibraryRoot[],
  entries: SampleLibraryEntry[],
  generated: SampleLibraryEntry[],
  filtering: boolean,
): SampleTreeRoot[] {
  const byRoot = Map.groupBy(entries, (entry) => entry.rootPath);
  const added = roots.map((root) => ({
    path: root.path,
    name: root.name,
    removable: true,
    contents: buildSampleTree(byRoot.get(root.path) ?? []),
  }));
  const own = {
    path: GENERATED_ROOT,
    name: "Generated",
    removable: false,
    contents: { folders: [], files: generated },
  };
  return [...added, own].filter(
    ({ removable, contents }) =>
      contents.folders.length > 0 || contents.files.length > 0 || (removable && !filtering),
  );
}

function indexingCount(progress: SampleLibraryScanProgress | null): {
  determinate: boolean;
  indexed: number;
  total: number;
  label: string;
} {
  if (progress === null || progress.total === null || progress.total === 0) {
    const found = progress?.found ?? 0;
    return {
      determinate: false,
      indexed: 0,
      total: 0,
      label: found > 0 ? `${found.toLocaleString()} found` : "Starting…",
    };
  }
  const indexed = Math.min(progress.indexed, progress.total);
  return {
    determinate: true,
    indexed,
    total: progress.total,
    label: `${indexed.toLocaleString()} of ${progress.total.toLocaleString()}`,
  };
}

function IndexingProgress({
  progress,
}: {
  progress: SampleLibraryScanProgress | null;
}) {
  const status = indexingCount(progress);
  return (
    <div className="editor-browser-index">
      <p className="editor-browser-index-label">Indexing samples</p>
      <progress
        className="editor-browser-index-bar"
        aria-label="Sample indexing progress"
        value={status.determinate ? status.indexed : undefined}
        max={status.determinate ? status.total : undefined}
        aria-valuetext={status.label}
      />
      <p className="editor-browser-index-count" role="status" aria-live="polite">
        {status.label}
      </p>
    </div>
  );
}

function AddFolderInvitation({ onAddFolder }: { onAddFolder: () => void }) {
  return (
    <BrowserEmptyState
      title="Add your own samples"
      description="Choose a folder of loops and one-shots to browse, preview and drag into your song."
    >
      <Button type="button" variant="secondary" size="sm" onClick={onAddFolder}>
        <FolderPlus size={14} aria-hidden />
        Add sample folder
      </Button>
    </BrowserEmptyState>
  );
}

/** Nothing matches the search and filter. */
function NoMatchingSamples({
  selection,
  search,
  onShowAll,
}: {
  selection: BrowserSelection;
  search: string;
  onShowAll: () => void;
}) {
  if (selection === "generated" && !search) {
    return (
      <BrowserEmptyState
        title="Nothing generated yet"
        description="Audio you generate in any project is kept here, ready for your next song."
      />
    );
  }
  return (
    <BrowserEmptyState
      title={search ? `No samples match “${search}”` : "No samples in this category"}
    >
      <Button type="button" variant="secondary" size="sm" onClick={onShowAll}>
        Show all samples
      </Button>
    </BrowserEmptyState>
  );
}

/** The samples, or what to do while there are none. */
function LibrarySamples({
  shown: { filtered, treeRoots, disclosure },
  selection,
  search,
  hasFolders,
  hasGenerated,
  loading,
  scanProgress,
  revealRootRef,
  onAddFolder,
  onRemoveRoot,
  onShowAll,
  ...rowActions
}: SampleRowActions & {
  shown: ReturnType<typeof useShownSamples>;
  selection: BrowserSelection;
  /** Without spaces around it. */
  search: string;
  hasFolders: boolean;
  hasGenerated: boolean;
  loading: boolean;
  scanProgress: SampleLibraryScanProgress | null;
  revealRootRef: RefObject<string | null>;
  onAddFolder: () => void;
  onRemoveRoot: (rootPath: string) => void;
  onShowAll: () => void;
}) {
  const generatedOnly = selection === "generated";
  if (generatedOnly && filtered.length > 0) {
    return <SampleRows entries={filtered} {...rowActions} />;
  }
  if (!hasFolders && !hasGenerated && !generatedOnly) {
    return loading ? (
      <IndexingProgress progress={scanProgress} />
    ) : (
      <AddFolderInvitation onAddFolder={onAddFolder} />
    );
  }
  if (treeRoots.length === 0) {
    return <NoMatchingSamples selection={selection} search={search} onShowAll={onShowAll} />;
  }
  const showsEverything = selection === "all" && !search;
  return (
    <>
      <SampleFolderTree
        roots={treeRoots}
        disclosure={disclosure}
        revealRootRef={revealRootRef}
        onRemoveRoot={onRemoveRoot}
        {...rowActions}
      />
      {!hasFolders && !loading && showsEverything && (
        <AddFolderInvitation onAddFolder={onAddFolder} />
      )}
    </>
  );
}

function BrowserFooter({
  count,
  scan,
}: {
  /** Such as `5,000+`, when there are more than the scan lists. */
  count: string;
  scan: { progress: SampleLibraryScanProgress | null } | null;
}) {
  return (
    <footer className="editor-browser-footer editor-browser-count">
      <span className="min-w-0 truncate tabular-nums">
        {scan ? `Indexing: ${indexingCount(scan.progress).label}` : `${count} ${count === "1" ? "item" : "items"}`}
      </span>
    </footer>
  );
}

/** The lines above and below the waveform. `duration` is 0 until the sample has loaded. */
function previewCaptions(
  entry: SampleLibraryEntry,
  duration: number,
): { place: string; details: string } {
  const place = sampleFolderName(entry);
  if (!entry.generated) {
    return { place, details: describeSamplePreview(entry.relativePath, duration > 0 ? duration : null) };
  }
  const { durationMs } = entry.generated;
  // Beside the volume there is only room for the model and the day.
  return {
    place: durationMs === null ? place : `${place} · ${formatPreviewClock(durationMs / 1000)}`,
    details: describeGeneratedSample({ ...entry.generated, durationMs: null }),
  };
}

function BrowserPreview({
  entry,
  onPlay,
  volume,
  onVolumeChange,
}: {
  entry: SampleLibraryEntry;
  onPlay: (entry: SampleLibraryEntry) => void;
  volume: number;
  onVolumeChange: (volume: number) => void;
}) {
  const [preview, setPreview] = useState(samplePreviewPlayer.snapshot);
  const [loaded, setLoaded] = useState<{ entryId: string; peaks: Float32Array } | null>(
    null,
  );
  const peaks = loaded && loaded.entryId === entry.id ? loaded.peaks : null;
  useEffect(() => samplePreviewPlayer.subscribe(setPreview), []);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { data } = await window.composer.library.readFile(entry.id);
        const next = await loadPreviewPeaks(entry.id, data);
        if (!cancelled) setLoaded({ entryId: entry.id, peaks: next });
      } catch {
        if (!cancelled) setLoaded(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [entry]);

  const active = preview.entryId === entry.id;
  const duration = active ? preview.duration : 0;
  const currentTime = active ? Math.min(preview.currentTime, duration || preview.currentTime) : 0;
  const playing = active && preview.playing;
  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;
  const { place, details } = previewCaptions(entry, duration);

  const toggle = () => {
    const snap = samplePreviewPlayer.snapshot;
    if (snap.entryId === entry.id && snap.playing) {
      samplePreviewPlayer.pause();
      return;
    }
    if (snap.entryId === entry.id && snap.duration > 0) {
      samplePreviewPlayer.resume();
      return;
    }
    onPlay(entry);
  };

  return (
    <div className="editor-browser-preview" role="group" aria-label="Sample preview">
      <span className="editor-browser-preview-play">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={playing ? "Pause preview" : "Play preview"}
          onClick={toggle}
        >
          {playing ? <Pause size={14} /> : <Play size={14} />}
        </Button>
      </span>
      <div className="editor-browser-preview-title">
        <p className="editor-browser-preview-name" title={entry.name}>
          {entry.name}
        </p>
        <p className="editor-browser-preview-meta">{place}</p>
      </div>
      <div className="editor-browser-preview-track">
        <SamplePreviewWaveform peaks={peaks} progress={progress} />
        {/* eslint-disable-next-line no-restricted-syntax -- invisible over the drawn waveform */}
        <input
          className="editor-browser-preview-position"
          type="range"
          min={0}
          max={duration > 0 ? duration : 1}
          step={0.01}
          value={duration > 0 ? Math.min(currentTime, duration) : 0}
          disabled={duration <= 0}
          aria-label="Preview position"
          aria-valuetext={
            duration > 0
              ? `${formatPreviewClock(currentTime)} of ${formatPreviewClock(duration)}`
              : "No preview loaded"
          }
          onChange={(event) => samplePreviewPlayer.seek(Number(event.target.value))}
        />
      </div>
      <div className="editor-browser-preview-details">
        <p className="editor-browser-preview-meta" title={details}>
          {details}
        </p>
        <Volume2 size={14} aria-hidden />
        <div className="editor-browser-volume">
          <Slider
            value={[volume]}
            min={0}
            max={1}
            step={0.01}
            aria-label="Preview volume"
            onValueChange={([next]) => onVolumeChange(next)}
          />
        </div>
      </div>
    </div>
  );
}

/** The samples that match the filter and search, in a list and in their folders. */
function useShownSamples({
  selection,
  search,
  roots,
  entries,
  generated,
}: {
  selection: BrowserSelection;
  search: string;
  roots: SampleLibraryRoot[];
  entries: SampleLibraryEntry[];
  generated: SampleLibraryEntry[];
}) {
  const filterKey =
    selection === "all" && !search.trim()
      ? ""
      : `${selection}:${search.trim()}`;
  const shown = useMemo(() => {
    const matching = (samples: SampleLibraryEntry[]) =>
      filterSampleLibraryEntries(samples, { ...filtersFor(selection), search });
    // Already newest first.
    if (selection === "generated") {
      return { filtered: matching(generated), treeRoots: [] };
    }
    const scannedIds = new Set(entries.map(({ id }) => id));
    const scanned = matching(withGeneratedDetails(entries, generated));
    const elsewhere = matching(generated.filter(({ id }) => !scannedIds.has(id)));
    return {
      filtered: [...scanned, ...elsewhere],
      treeRoots: sampleTreeRoots(roots, scanned, elsewhere, filterKey !== ""),
    };
  }, [entries, filterKey, generated, roots, search, selection]);
  // Held here because the tree goes away while nothing matches.
  const disclosure = useFolderDisclosure(filterKey);
  return { ...shown, disclosure };
}

/** Plays the chosen sample. It stays while it is listed or sounding, until the panel closes. */
function useSamplePreview(
  active: boolean,
  listed: readonly SampleLibraryEntry[],
  onError: (message: string | null) => void,
) {
  const [chosen, setChosen] = useState<SampleLibraryEntry | null>(null);
  const [loadingRequest, setLoadingRequest] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [previewVolume, setPreviewVolume] = useState(getPreviewVolume);
  const previewRequestRef = useRef(0);

  useEffect(() => samplePreviewPlayer.subscribe((preview) => setPlaying(preview.playing)), []);

  useEffect(() => {
    samplePreviewPlayer.setVolume(previewVolume);
  }, [previewVolume]);

  useEffect(() => {
    if (!active) {
      previewRequestRef.current += 1;
      samplePreviewPlayer.stop();
    }
  }, [active]);

  useEffect(() => {
    return () => {
      previewRequestRef.current += 1;
      samplePreviewPlayer.stop();
    };
  }, []);

  const listedEntry = useMemo(
    () => listed.find((entry) => entry.id === chosen?.id) ?? null,
    [listed, chosen],
  );
  const isSounding = playing || loadingRequest !== null;
  const previewedEntry = listedEntry ?? (isSounding ? chosen : null);
  // Forgotten once it is neither, so the player doesn't come back on its own.
  if (chosen && !previewedEntry) setChosen(null);
  const hasPreviewedEntry = previewedEntry !== null;
  useEffect(() => {
    if (!hasPreviewedEntry) samplePreviewPlayer.stop();
  }, [hasPreviewedEntry]);

  const handlePreview = useCallback(async (entry: SampleLibraryEntry) => {
    const requestId = previewRequestRef.current + 1;
    previewRequestRef.current = requestId;
    setChosen(entry);
    setLoadingRequest(requestId);
    onError(null);
    try {
      const { data } = await window.composer.library.readFile(entry.id);
      if (previewRequestRef.current === requestId) await samplePreviewPlayer.play(entry.id, data);
    } catch (err) {
      if (previewRequestRef.current === requestId) {
        onError(errorMessage(err, "Preview failed."));
        samplePreviewPlayer.stop();
      }
    }
    setLoadingRequest((current) => (current === requestId ? null : current));
  }, [onError]);

  const changePreviewVolume = useCallback((volume: number) => {
    setPreviewVolume(volume);
    rememberPreviewVolume(volume);
  }, []);

  return { previewedEntry, handlePreview, previewVolume, changePreviewVolume };
}

export function LoopBrowserPanel({ active }: { active: boolean }) {
  const { generated, refreshGenerated } = useGeneratedSamples(active);
  const [error, setError] = useState<string | null>(null);
  const { roots, entries, truncated, loading, scanProgress, refresh } = useSampleLibraryScan(
    active,
    setError,
  );
  const [search, setSearch] = useState("");
  const [selection, setSelection] = useState<BrowserSelection>("all");
  const searchRef = useRef<HTMLInputElement>(null);
  const addedRootRef = useRef<string | null>(null);
  const shown = useShownSamples({
    selection,
    search,
    roots,
    entries,
    generated,
  });
  const { previewedEntry, handlePreview, previewVolume, changePreviewVolume } = useSamplePreview(
    active,
    shown.filtered,
    setError,
  );

  const showAll = useCallback(() => {
    setSelection("all");
    setSearch("");
  }, []);

  const handleAddFolder = useCallback(async () => {
    setError(null);
    try {
      const root = await window.composer.library.addRoot();
      if (!root) return;
      showAll();
      addedRootRef.current = root.path;
      await refresh(true);
    } catch (err) {
      setError(errorMessage(err, "Could not add folder."));
    }
  }, [refresh, showAll]);

  const handleRemoveRoot = useCallback(
    async (rootPath: string) => {
      setError(null);
      try {
        await window.composer.library.removeRoot(rootPath);
        await refresh(true);
      } catch (err) {
        setError(errorMessage(err, "Could not remove folder."));
      }
    },
    [refresh],
  );

  const handleDragStart = useCallback(
    (event: React.DragEvent<HTMLElement>, entry: SampleLibraryEntry) => {
      event.dataTransfer.setData(LIBRARY_SAMPLE_MIME, entry.id);
      event.dataTransfer.setData("text/plain", entry.name);
      event.dataTransfer.effectAllowed = "copy";
    },
    [],
  );

  const generatedOnly = selection === "generated";

  return (
    <div className="editor-browser-panel">
      <header className="editor-browser-header">
        <div className="editor-browser-search">
          <Search size={14} aria-hidden />
          <Input
            ref={searchRef}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search samples"
            aria-label="Search samples"
            inset="start"
            spellCheck={false}
          />
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Add sample folder"
          title="Add sample folder"
          onClick={() => void handleAddFolder()}
        >
          <FolderPlus size={14} />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Refresh library"
          title="Refresh library"
          onClick={() => {
            void refresh(true);
            refreshGenerated();
          }}
        >
          <RefreshCw size={14} />
        </Button>
      </header>

      {error && (
        <div className="editor-browser-error" role="alert">
          <span className="min-w-0 flex-1">{error}</span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setError(null)}
          >
            Dismiss
          </Button>
        </div>
      )}

      <div className="editor-browser-body">
        <nav className="editor-browser-nav" aria-label="Sample library">
          <EditorChoices
            editor="browser-chip"
            label="Show"
            choices={FILTERS}
            value={selection}
            onValueChange={setSelection}
          />
        </nav>

        <LoopList>
          <LibrarySamples
            shown={shown}
            selection={selection}
            search={search.trim()}
            hasFolders={roots.length > 0}
            hasGenerated={generated.length > 0}
            loading={loading}
            scanProgress={scanProgress}
            revealRootRef={addedRootRef}
            onAddFolder={() => void handleAddFolder()}
            onRemoveRoot={(rootPath) => void handleRemoveRoot(rootPath)}
            onShowAll={() => {
              showAll();
              // The button that had the focus goes away.
              searchRef.current?.focus();
            }}
            selectedId={previewedEntry?.id ?? null}
            onDragStart={handleDragStart}
            onPreview={(entry) => void handlePreview(entry)}
          />
        </LoopList>
      </div>

      {previewedEntry && (
        <BrowserPreview
          entry={previewedEntry}
          onPlay={(entry) => void handlePreview(entry)}
          volume={previewVolume}
          onVolumeChange={changePreviewVolume}
        />
      )}

      <BrowserFooter
        count={`${shown.filtered.length.toLocaleString()}${truncated && !generatedOnly ? "+" : ""}`}
        scan={loading ? { progress: scanProgress } : null}
      />
    </div>
  );
}
