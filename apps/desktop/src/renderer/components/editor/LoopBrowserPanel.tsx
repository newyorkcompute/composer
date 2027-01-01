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
import { LoopList } from "@/components/ui/editor-chrome";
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
  describeSampleBriefly,
  describeSamplePreview,
  filterSampleLibraryEntries,
  formatPreviewClock,
  LIBRARY_SAMPLE_MIME,
  SAMPLE_LIBRARY_MAX_ENTRIES,
  sampleFolderName,
  type SampleLibraryEntry,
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
import { ActiveFilters, activeFilters, FilterMenu, NO_FILTER, type SampleFilter } from "./SampleFilter";
import { SamplePreviewWaveform } from "./SamplePreviewWaveform";

/** Stands in for a path in the tree. Real folders have absolute paths. */
const GENERATED_ROOT = "generated";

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
  filter,
  search,
  onShowAll,
}: {
  filter: SampleFilter;
  search: string;
  onShowAll: () => void;
}) {
  if (filter.kind === "generated" && filter.instrument === "All" && !search) {
    return (
      <BrowserEmptyState
        title="Nothing generated yet"
        description="Audio you generate in any project is kept here, ready for your next song."
      />
    );
  }
  return (
    <BrowserEmptyState
      title={search ? `No samples match “${search}”` : "No samples match this filter"}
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
  filter,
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
  filter: SampleFilter;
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
  const generatedOnly = filter.kind === "generated";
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
    return <NoMatchingSamples filter={filter} search={search} onShowAll={onShowAll} />;
  }
  const showsEverything = activeFilters(filter).length === 0 && !search;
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

/** Only while there is something to say about the scan. */
function ScanFooter({
  scan,
  truncated,
}: {
  scan: { progress: SampleLibraryScanProgress | null } | null;
  truncated: boolean;
}) {
  if (!scan && !truncated) return null;
  return (
    <footer className="editor-browser-footer editor-browser-count">
      <span className="min-w-0 text-pretty tabular-nums">
        {scan
          ? `Indexing: ${indexingCount(scan.progress).label}`
          : `Only the first ${SAMPLE_LIBRARY_MAX_ENTRIES.toLocaleString()} samples in your folders are listed.`}
      </span>
    </footer>
  );
}

/** The lines around the waveform. `duration` is 0 until the sample has loaded. */
function previewCaptions(
  entry: SampleLibraryEntry,
  duration: number,
): { origin: string; prompt: string | null; details: string } {
  if (!entry.generated) {
    return {
      origin: sampleFolderName(entry),
      prompt: null,
      details: describeSamplePreview(entry.relativePath, duration > 0 ? duration : null),
    };
  }
  return {
    origin: describeGeneratedSample(entry.generated),
    prompt: entry.generated.prompt,
    details: describeSampleBriefly(entry) ?? "",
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
  const { origin, prompt, details } = previewCaptions(entry, duration);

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
        <p className="editor-browser-preview-meta">{origin}</p>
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
      {prompt && (
        <p className="editor-browser-preview-prompt" title={prompt}>
          {prompt}
        </p>
      )}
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
  filter,
  search,
  roots,
  entries,
  generated,
}: {
  filter: SampleFilter;
  search: string;
  roots: SampleLibraryRoot[];
  entries: SampleLibraryEntry[];
  generated: SampleLibraryEntry[];
}) {
  const filterKey =
    activeFilters(filter).length === 0 && !search.trim()
      ? ""
      : `${filter.kind}:${filter.instrument}:${search.trim()}`;
  const shown = useMemo(() => {
    const matching = (samples: SampleLibraryEntry[]) =>
      filterSampleLibraryEntries(samples, {
        instrument: filter.instrument,
        kind: filter.kind === "loop" || filter.kind === "one-shot" ? filter.kind : undefined,
        search,
      });
    const scannedIds = new Set(entries.map(({ id }) => id));
    const unscanned = generated.filter(({ id }) => !scannedIds.has(id));
    const total = entries.length + unscanned.length;
    // Already newest first.
    if (filter.kind === "generated") {
      return { filtered: matching(generated), treeRoots: [], total };
    }
    const scanned = matching(withGeneratedDetails(entries, generated));
    const elsewhere = matching(unscanned);
    return {
      filtered: [...scanned, ...elsewhere],
      treeRoots: sampleTreeRoots(roots, scanned, elsewhere, filterKey !== ""),
      total,
    };
  }, [entries, filter, filterKey, generated, roots, search]);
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
  const [filter, setFilter] = useState(NO_FILTER);
  const searchRef = useRef<HTMLInputElement>(null);
  const addedRootRef = useRef<string | null>(null);
  const shown = useShownSamples({
    filter,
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
    setFilter(NO_FILTER);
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

  return (
    <div className="editor-browser-panel">
      <div className="editor-browser-actions">
        <Button
          type="button"
          variant="quiet"
          size="icon-sm"
          aria-label="Add sample folder"
          title="Add sample folder"
          onClick={() => void handleAddFolder()}
        >
          <FolderPlus size={14} />
        </Button>
        <Button
          type="button"
          variant="quiet"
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
      </div>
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
          <FilterMenu filter={filter} onFilterChange={setFilter} />
        </div>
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
        <ActiveFilters
          filter={filter}
          onFilterChange={(next) => {
            setFilter(next);
            // The button that had the focus goes away.
            searchRef.current?.focus();
          }}
          count={shown.filtered.length}
          total={shown.total}
        />

        <LoopList>
          <LibrarySamples
            shown={shown}
            filter={filter}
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

      <ScanFooter scan={loading ? { progress: scanProgress } : null} truncated={truncated} />
    </div>
  );
}
