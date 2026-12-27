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
import { EditorButton, LoopList } from "@/components/ui/editor-chrome";
import { Input } from "@composer/ui/components/input";
import { Slider } from "@composer/ui/components/slider";
import {
  samplePreviewPlayer,
} from "@/lib/audio/sample-preview";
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
  type SampleRowActions,
  type SampleTreeRoot,
} from "./SampleFolderTree";
import { SamplePreviewWaveform } from "./SamplePreviewWaveform";

type BrowserSelection =
  | { type: "all" }
  | { type: "generated" }
  | { type: "kind"; kind: SampleLibraryKind }
  | { type: "instrument"; tag: SampleLibraryInstrumentTag };

const ALL_SAMPLES: BrowserSelection = { type: "all" };
/** Stands in for a path in the tree. Real folders have absolute paths. */
const GENERATED_ROOT = "generated";

function selectionKey(selection: BrowserSelection): string {
  switch (selection.type) {
    case "all":
    case "generated":
      return selection.type;
    case "kind":
      return `kind:${selection.kind}`;
    case "instrument":
      return `instrument:${selection.tag}`;
  }
}

function filtersFor(selection: BrowserSelection): {
  instrument: SampleLibraryInstrumentTag | "All";
  kind?: SampleLibraryKind;
} {
  switch (selection.type) {
    case "all":
    case "generated":
      return { instrument: "All" };
    case "kind":
      return { instrument: "All", kind: selection.kind };
    case "instrument":
      return { instrument: selection.tag };
  }
}

function emptySamplesMessage(search: string, selection: BrowserSelection): string {
  const trimmed = search.trim();
  if (trimmed) {
    return `No samples match “${trimmed}”.`;
  }
  if (selection.type === "generated") {
    return "Audio you generate in any project is kept here, ready for your next song.";
  }
  return "No samples in this category.";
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

function BrowserFilterChip({
  selected,
  label,
  onClick,
}: {
  selected: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <EditorButton
      editor="browser-chip"
      active={selected}
      aria-current={selected ? "true" : undefined}
      onClick={onClick}
    >
      {label}
    </EditorButton>
  );
}

function FilterChips({
  selection,
  onSelect,
}: {
  selection: BrowserSelection;
  onSelect: (selection: BrowserSelection) => void;
}) {
  const activeKey = selectionKey(selection);
  return (
    <div className="editor-browser-chips">
      <BrowserFilterChip
        selected={activeKey === "all"}
        label="All"
        onClick={() => onSelect(ALL_SAMPLES)}
      />
      <BrowserFilterChip
        selected={activeKey === "generated"}
        label="Generated"
        onClick={() => onSelect({ type: "generated" })}
      />
      <BrowserFilterChip
        selected={activeKey === "kind:loop"}
        label="Loops"
        onClick={() => onSelect({ type: "kind", kind: "loop" })}
      />
      <BrowserFilterChip
        selected={activeKey === "kind:one-shot"}
        label="One-Shots"
        onClick={() => onSelect({ type: "kind", kind: "one-shot" })}
      />
      {SAMPLE_LIBRARY_INSTRUMENT_TAGS.map((tag) => (
        <BrowserFilterChip
          key={tag}
          selected={activeKey === `instrument:${tag}`}
          label={tag}
          onClick={() => onSelect({ type: "instrument", tag })}
        />
      ))}
    </div>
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
    <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
      <p className="text-sm font-medium">Sample library</p>
      <p className="text-sm text-pretty text-muted-foreground">
        Add a folder of samples to browse, preview, and drag onto the grid.
      </p>
      <Button type="button" variant="outline" size="sm" onClick={onAddFolder}>
        <FolderPlus size={14} />
        Add Sample Folder
      </Button>
    </div>
  );
}

/** The samples, or what to show while there are none. */
function LibrarySamples({
  shown: { filtered, treeRoots, disclosure },
  emptyMessage,
  generatedOnly,
  libraryEmpty,
  loading,
  scanProgress,
  revealRootRef,
  onAddFolder,
  onRemoveRoot,
  ...rowActions
}: SampleRowActions & {
  shown: ReturnType<typeof useShownSamples>;
  emptyMessage: string;
  generatedOnly: boolean;
  libraryEmpty: boolean;
  loading: boolean;
  scanProgress: SampleLibraryScanProgress | null;
  revealRootRef: RefObject<string | null>;
  onAddFolder: () => void;
  onRemoveRoot: (rootPath: string) => void;
}) {
  if (generatedOnly && filtered.length > 0) {
    return <SampleRows entries={filtered} {...rowActions} />;
  }
  if (treeRoots.length > 0) {
    return (
      <SampleFolderTree
        roots={treeRoots}
        disclosure={disclosure}
        revealRootRef={revealRootRef}
        onRemoveRoot={onRemoveRoot}
        {...rowActions}
      />
    );
  }
  if (libraryEmpty && !generatedOnly) {
    return loading ? (
      <IndexingProgress progress={scanProgress} />
    ) : (
      <AddFolderInvitation onAddFolder={onAddFolder} />
    );
  }
  return (
    <div className="px-4 py-10 text-center text-sm text-pretty text-muted-foreground">
      {emptyMessage}
    </div>
  );
}

function BrowserFooter({
  count,
  scan,
  volume,
  onVolumeChange,
}: {
  /** Such as `5,000+`, when there are more than the scan lists. */
  count: string;
  scan: { progress: SampleLibraryScanProgress | null } | null;
  volume: number;
  onVolumeChange: (volume: number) => void;
}) {
  return (
    <footer className="editor-browser-footer">
      <span className="min-w-0 flex-1 truncate tabular-nums">
        {scan ? `Indexing: ${indexingCount(scan.progress).label}` : `${count} Items`}
      </span>
      <Volume2 size={14} className="shrink-0 text-muted-foreground" aria-hidden />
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
    </footer>
  );
}

function BrowserPreview({
  entry,
  onPlay,
}: {
  entry: SampleLibraryEntry | null;
  onPlay: (entry: SampleLibraryEntry) => void;
}) {
  const [preview, setPreview] = useState(samplePreviewPlayer.snapshot);
  const [loaded, setLoaded] = useState<{ entryId: string; peaks: Float32Array } | null>(
    null,
  );
  const peaks = loaded && loaded.entryId === entry?.id ? loaded.peaks : null;
  useEffect(() => samplePreviewPlayer.subscribe(setPreview), []);
  useEffect(() => {
    if (!entry) return;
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

  const active = entry !== null && preview.entryId === entry.id;
  const duration = active ? preview.duration : 0;
  const currentTime = active ? Math.min(preview.currentTime, duration || preview.currentTime) : 0;
  const playing = active && preview.playing;
  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;
  const details =
    entry &&
    (entry.generated
      ? describeGeneratedSample(entry.generated)
      : describeSamplePreview(entry.relativePath, duration > 0 ? duration : null));

  const toggle = () => {
    if (!entry) return;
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
          aria-pressed={playing}
          disabled={!entry}
          onClick={toggle}
        >
          {playing ? <Pause size={14} /> : <Play size={14} />}
        </Button>
      </span>
      <div className="editor-browser-preview-title">
        {entry ? (
          <>
            <p className="editor-browser-preview-name" title={entry.name}>
              {entry.name}
            </p>
            <p className="editor-browser-preview-meta">{sampleFolderName(entry)}</p>
          </>
        ) : (
          <p className="editor-browser-preview-meta">Select a sample to preview</p>
        )}
      </div>
      <div className="editor-browser-preview-track">
        {entry ? <SamplePreviewWaveform peaks={peaks} progress={progress} /> : null}
        {/* eslint-disable-next-line no-restricted-syntax -- invisible over the drawn waveform */}
        <input
          className="editor-browser-preview-position"
          type="range"
          min={0}
          max={duration > 0 ? duration : 1}
          step={0.01}
          value={duration > 0 ? Math.min(currentTime, duration) : 0}
          disabled={!entry || duration <= 0}
          aria-label="Preview position"
          aria-valuetext={
            duration > 0
              ? `${formatPreviewClock(currentTime)} of ${formatPreviewClock(duration)}`
              : "No preview loaded"
          }
          onChange={(event) => samplePreviewPlayer.seek(Number(event.target.value))}
        />
      </div>
      <p className="editor-browser-preview-meta">{details}</p>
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
    selection.type === "all" && !search.trim()
      ? ""
      : `${selectionKey(selection)}:${search.trim()}`;
  const shown = useMemo(() => {
    const matching = (samples: SampleLibraryEntry[]) =>
      filterSampleLibraryEntries(samples, { ...filtersFor(selection), search });
    // Already newest first.
    if (selection.type === "generated") {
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

/** Plays the chosen sample, for as long as it is listed and the panel is open. */
function useSamplePreview(
  active: boolean,
  listed: readonly SampleLibraryEntry[],
  onError: (message: string | null) => void,
) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [previewVolume, setPreviewVolume] = useState(0.8);
  const previewRequestRef = useRef(0);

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

  const selectedEntry = useMemo(
    () => listed.find((entry) => entry.id === selectedId) ?? null,
    [listed, selectedId],
  );
  const hasSelectedEntry = selectedEntry !== null;
  useEffect(() => {
    if (!hasSelectedEntry) samplePreviewPlayer.stop();
  }, [hasSelectedEntry]);

  const handlePreview = useCallback(async (entry: SampleLibraryEntry) => {
    const requestId = previewRequestRef.current + 1;
    previewRequestRef.current = requestId;
    setSelectedId(entry.id);
    onError(null);
    try {
      const { data } = await window.composer.library.readFile(entry.id);
      if (previewRequestRef.current !== requestId) return;
      await samplePreviewPlayer.play(entry.id, data);
    } catch (err) {
      if (previewRequestRef.current !== requestId) return;
      onError(errorMessage(err, "Preview failed."));
      samplePreviewPlayer.stop();
    }
  }, [onError]);

  return { selectedEntry, handlePreview, previewVolume, setPreviewVolume };
}

export function LoopBrowserPanel({ active }: { active: boolean }) {
  const { generated, refreshGenerated } = useGeneratedSamples(active);
  const [error, setError] = useState<string | null>(null);
  const { roots, entries, truncated, loading, scanProgress, refresh } = useSampleLibraryScan(
    active,
    setError,
  );
  const [search, setSearch] = useState("");
  const [selection, setSelection] = useState<BrowserSelection>(ALL_SAMPLES);
  const addedRootRef = useRef<string | null>(null);
  const shown = useShownSamples({
    selection,
    search,
    roots,
    entries,
    generated,
  });
  const { selectedEntry, handlePreview, previewVolume, setPreviewVolume } = useSamplePreview(
    active,
    shown.filtered,
    setError,
  );

  const handleAddFolder = useCallback(async () => {
    setError(null);
    try {
      const root = await window.composer.library.addRoot();
      if (!root) return;
      setSelection(ALL_SAMPLES);
      setSearch("");
      addedRootRef.current = root.path;
      await refresh(true);
    } catch (err) {
      setError(errorMessage(err, "Could not add folder."));
    }
  }, [refresh]);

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
    (event: React.DragEvent<HTMLButtonElement>, entry: SampleLibraryEntry) => {
      event.dataTransfer.setData(LIBRARY_SAMPLE_MIME, entry.id);
      event.dataTransfer.setData("text/plain", entry.name);
      event.dataTransfer.effectAllowed = "copy";
    },
    [],
  );

  const generatedOnly = selection.type === "generated";

  return (
    <div className="editor-browser-panel">
      <header className="editor-browser-header">
        <div className="editor-browser-search">
          <Search size={14} aria-hidden />
          <Input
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
          <FilterChips selection={selection} onSelect={setSelection} />
        </nav>

        <LoopList>
          <LibrarySamples
            shown={shown}
            emptyMessage={emptySamplesMessage(search, selection)}
            generatedOnly={generatedOnly}
            libraryEmpty={roots.length === 0 && generated.length === 0}
            loading={loading}
            scanProgress={scanProgress}
            revealRootRef={addedRootRef}
            onAddFolder={() => void handleAddFolder()}
            onRemoveRoot={(rootPath) => void handleRemoveRoot(rootPath)}
            selectedId={selectedEntry?.id ?? null}
            onDragStart={handleDragStart}
            onPreview={(entry) => void handlePreview(entry)}
          />
        </LoopList>
      </div>

      <BrowserPreview
        entry={selectedEntry}
        onPlay={(entry) => void handlePreview(entry)}
      />

      <BrowserFooter
        count={`${shown.filtered.length.toLocaleString()}${truncated && !generatedOnly ? "+" : ""}`}
        scan={loading ? { progress: scanProgress } : null}
        volume={previewVolume}
        onVolumeChange={setPreviewVolume}
      />
    </div>
  );
}
