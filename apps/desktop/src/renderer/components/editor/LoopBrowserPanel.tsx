"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AudioWaveform,
  ChevronRight,
  Folder,
  FolderPlus,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  Search,
  Volume2,
  X,
} from "lucide-react";

import { errorMessage } from "@/lib/ipc-error-message";
import { Button } from "@/components/ui/button";
import { EditorButton } from "@/components/ui/editor-chrome";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Slider } from "@/components/ui/slider";
import {
  mimeTypeForAudioExtension,
  samplePreviewPlayer,
} from "@/lib/audio/sample-preview";
import { loadPreviewPeaks } from "@/lib/audio/sample-preview-waveform";
import { cn } from "@/lib/utils";
import {
  describeSamplePreview,
  filterSampleLibraryEntries,
  formatPreviewClock,
  inferSampleKind,
  LIBRARY_SAMPLE_MIME,
  listSampleFolder,
  parseSampleLibraryScanProgress,
  SAMPLE_LIBRARY_INSTRUMENT_TAGS,
  type SampleLibraryEntry,
  type SampleLibraryInstrumentTag,
  type SampleLibraryKind,
  type SampleLibraryRoot,
  type SampleLibraryScanProgress,
} from "../../../shared/sample-library";
import { SamplePreviewWaveform } from "./SamplePreviewWaveform";

type BrowserSelection =
  | { type: "all" }
  | { type: "kind"; kind: SampleLibraryKind }
  | { type: "instrument"; tag: SampleLibraryInstrumentTag }
  | { type: "location"; rootPath: string; directory: string };

const ALL_SAMPLES: BrowserSelection = { type: "all" };

function selectionKey(selection: BrowserSelection): string {
  switch (selection.type) {
    case "all":
      return "all";
    case "kind":
      return `kind:${selection.kind}`;
    case "instrument":
      return `instrument:${selection.tag}`;
    case "location":
      return `location:${selection.rootPath}:${selection.directory}`;
  }
}

function filtersFor(selection: BrowserSelection): {
  instrument: SampleLibraryInstrumentTag | "All";
  kind?: SampleLibraryKind;
  rootPath?: string;
} {
  switch (selection.type) {
    case "all":
      return { instrument: "All" };
    case "kind":
      return { instrument: "All", kind: selection.kind };
    case "instrument":
      return { instrument: selection.tag };
    case "location":
      return { instrument: "All", rootPath: selection.rootPath };
  }
}

function emptySamplesMessage(search: string, selection: BrowserSelection): string {
  const trimmed = search.trim();
  if (trimmed) {
    return `No samples match “${trimmed}”.`;
  }
  if (selection.type === "location") {
    return "No samples in this folder yet.";
  }
  if (selection.type === "all") {
    return "No samples in these folders yet. Add a folder or refresh the library.";
  }
  return "No samples in this category.";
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

function SampleFileRow({
  entry,
  selected,
  onDragStart,
  onPreview,
}: {
  entry: SampleLibraryEntry;
  selected: boolean;
  onDragStart: (
    event: React.DragEvent<HTMLButtonElement>,
    entry: SampleLibraryEntry,
  ) => void;
  onPreview: (entry: SampleLibraryEntry) => void;
}) {
  const kind = inferSampleKind(entry.relativePath);
  const Icon = kind === "loop" ? Repeat : AudioWaveform;
  return (
    <li>
      {/* eslint-disable-next-line no-restricted-syntax -- dragged onto the timeline */}
      <button
        type="button"
        className={cn("editor-browser-row", selected && "is-selected")}
        draggable
        onDragStart={(event) => onDragStart(event, entry)}
        onClick={() => onPreview(entry)}
        aria-pressed={selected}
        title={`${entry.name}\n${entry.relativePath}\nClick to preview. Drag onto the grid.`}
      >
        <Icon size={14} className="editor-browser-file-icon" aria-hidden />
        <span className="editor-browser-row-name">{entry.name}</span>
      </button>
    </li>
  );
}

function sampleIsInsideFolder(relativePath: string, directory: string): boolean {
  if (!directory) return true;
  return relativePath.replace(/\\/g, "/").startsWith(`${directory}/`);
}

function LoopBrowserList({
  loading,
  progress,
  filtered,
  search,
  selection,
  selectedId,
  onDragStart,
  onPreview,
}: {
  loading: boolean;
  progress: SampleLibraryScanProgress | null;
  filtered: readonly SampleLibraryEntry[];
  search: string;
  selection: BrowserSelection;
  selectedId: string | null;
  onDragStart: (
    event: React.DragEvent<HTMLButtonElement>,
    entry: SampleLibraryEntry,
  ) => void;
  onPreview: (entry: SampleLibraryEntry) => void;
}) {
  if (loading) {
    return <IndexingProgress progress={progress} />;
  }
  if (filtered.length === 0) {
    return (
      <div className="px-4 py-10 text-center text-sm text-pretty text-muted-foreground">
        {emptySamplesMessage(search, selection)}
      </div>
    );
  }
  return (
    <ul className="editor-browser-rows" aria-label="Samples">
      {filtered.map((entry) => (
        <SampleFileRow
          key={entry.id}
          entry={entry}
          selected={entry.id === selectedId}
          onDragStart={onDragStart}
          onPreview={onPreview}
        />
      ))}
    </ul>
  );
}

function FolderBranch({
  rootPath,
  path,
  name,
  entries,
  selectedKey,
  onSelect,
}: {
  rootPath: string;
  path: string;
  name: string;
  entries: readonly SampleLibraryEntry[];
  selectedKey: string;
  onSelect: (rootPath: string, directory: string) => void;
}) {
  const childFolders = listSampleFolder(entries, path).folders;
  const [open, setOpen] = useState(false);
  const selected = selectedKey === `location:${rootPath}:${path}`;
  return (
    <li>
      <div className={cn("editor-browser-location", selected && "is-selected")}>
        {childFolders.length > 0 ? (
          <EditorButton
            editor="browser-disclose"
            aria-expanded={open}
            aria-label={`${open ? "Collapse" : "Expand"} ${name}`}
            onClick={() => setOpen((value) => !value)}
          >
            <ChevronRight size={12} className={cn(open && "is-open")} aria-hidden />
          </EditorButton>
        ) : (
          <span className="editor-browser-location-spacer" aria-hidden />
        )}
        <EditorButton
          editor="browser-folder"
          aria-current={selected ? "true" : undefined}
          aria-label={`${name} folder`}
          title={name}
          onClick={() => onSelect(rootPath, path)}
        >
          <Folder size={14} aria-hidden />
          <span>{name}</span>
        </EditorButton>
      </div>
      {open && childFolders.length > 0 ? (
        <ul className="editor-browser-folder-tree">
          {childFolders.map((folder) => (
            <FolderBranch
              key={folder.path}
              rootPath={rootPath}
              path={folder.path}
              name={folder.name}
              entries={entries}
              selectedKey={selectedKey}
              onSelect={onSelect}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function LocationBranch({
  root,
  entries,
  selectedKey,
  onSelect,
  onRemove,
}: {
  root: SampleLibraryRoot;
  entries: readonly SampleLibraryEntry[];
  selectedKey: string;
  onSelect: (rootPath: string, directory: string) => void;
  onRemove: (rootPath: string) => void;
}) {
  const childFolders = listSampleFolder(entries, "").folders;
  const [open, setOpen] = useState(true);
  const selected = selectedKey === `location:${root.path}:`;
  return (
    <li>
      <div className={cn("editor-browser-location", selected && "is-selected")}>
        {childFolders.length > 0 ? (
          <EditorButton
            editor="browser-disclose"
            aria-expanded={open}
            aria-label={`${open ? "Collapse" : "Expand"} ${root.name}`}
            onClick={() => setOpen((value) => !value)}
          >
            <ChevronRight size={12} className={cn(open && "is-open")} aria-hidden />
          </EditorButton>
        ) : (
          <span className="editor-browser-location-spacer" aria-hidden />
        )}
        <EditorButton
          editor="browser-folder"
          aria-current={selected ? "true" : undefined}
          title={root.path}
          onClick={() => onSelect(root.path, "")}
        >
          <Folder size={14} aria-hidden />
          <span>{root.name}</span>
        </EditorButton>
        <span className="editor-browser-location-remove">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Remove ${root.name}`}
            onClick={() => onRemove(root.path)}
          >
            <X size={10} />
          </Button>
        </span>
      </div>
      {open && childFolders.length > 0 ? (
        <ul className="editor-browser-folder-tree">
          {childFolders.map((folder) => (
            <FolderBranch
              key={folder.path}
              rootPath={root.path}
              path={folder.path}
              name={folder.name}
              entries={entries}
              selectedKey={selectedKey}
              onSelect={onSelect}
            />
          ))}
        </ul>
      ) : null}
    </li>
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
  const caption = !entry
    ? "Select a sample to preview"
    : describeSamplePreview(entry.relativePath, duration > 0 ? duration : null) ||
      entry.name;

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
    <div className="editor-browser-preview">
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
      <p className="editor-browser-preview-meta">{caption}</p>
    </div>
  );
}

/** Memoized so that zooming the arrangement does not redraw it. */
export const LoopBrowserPanel = memo(function LoopBrowserPanel({ active }: { active: boolean }) {
  const [roots, setRoots] = useState<SampleLibraryRoot[]>([]);
  const [entries, setEntries] = useState<SampleLibraryEntry[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [loadingRequest, setLoadingRequest] = useState<number | null>(0);
  const [scanProgress, setScanProgress] = useState<SampleLibraryScanProgress | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [chosenSelection, setSelection] = useState<BrowserSelection>(ALL_SAMPLES);
  // A folder that was removed, or is still being added, shows every sample.
  const selection =
    chosenSelection.type === "location" &&
    !roots.some((root) => root.path === chosenSelection.rootPath)
      ? ALL_SAMPLES
      : chosenSelection;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [previewVolume, setPreviewVolume] = useState(0.8);
  const previewRequestRef = useRef(0);
  const refreshRequestRef = useRef(0);
  const scanningRef = useRef(false);
  const loading = loadingRequest !== null;

  const startScan = useCallback((requestId: number) => {
    refreshRequestRef.current = requestId;
    scanningRef.current = true;
    setScanProgress(null);
    setLoadingRequest(requestId);
    setError(null);
  }, []);

  const finishScan = useCallback((requestId: number) => {
    if (refreshRequestRef.current !== requestId) return;
    scanningRef.current = false;
    setLoadingRequest(null);
  }, []);

  const refresh = useCallback(async (force = false) => {
    const requestId = refreshRequestRef.current + 1;
    startScan(requestId);
    try {
      const [nextRoots, scan] = await Promise.all([
        window.composer.library.listRoots(),
        window.composer.library.listEntries(force),
      ]);
      if (refreshRequestRef.current !== requestId) return;
      setRoots(nextRoots);
      setEntries(scan.entries);
      setTruncated(scan.truncated);
    } catch (err) {
      if (refreshRequestRef.current !== requestId) return;
      setError(errorMessage(err, "Failed to load library."));
    } finally {
      finishScan(requestId);
    }
  }, [finishScan, startScan]);

  useEffect(() => {
    return window.composer.library.onScanProgress((progress) => {
      if (!scanningRef.current) return;
      const parsed = parseSampleLibraryScanProgress(progress);
      if (!parsed) return;
      setScanProgress(parsed);
    });
  }, []);

  useEffect(() => {
    if (!active) return;
    const requestId = refreshRequestRef.current + 1;
    startScan(requestId);
    void (async () => {
      try {
        const [nextRoots, scan] = await Promise.all([
          window.composer.library.listRoots(),
          window.composer.library.listEntries(false),
        ]);
        if (refreshRequestRef.current !== requestId) return;
        setRoots(nextRoots);
        setEntries(scan.entries);
        setTruncated(scan.truncated);
      } catch (err) {
        if (refreshRequestRef.current !== requestId) return;
        setError(errorMessage(err, "Failed to load library."));
      } finally {
        finishScan(requestId);
      }
    })();
    return () => {
      refreshRequestRef.current += 1;
      scanningRef.current = false;
    };
  }, [active, finishScan, startScan]);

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

  const filtered = useMemo(() => {
    const filters = filtersFor(selection);
    const directory = selection.type === "location" ? selection.directory : "";
    return filterSampleLibraryEntries(entries, {
      instrument: filters.instrument,
      search,
      rootPath: filters.rootPath,
      kind: filters.kind,
    })
      .filter((entry) => sampleIsInsideFolder(entry.relativePath, directory))
      .sort((a, b) =>
        a.name.localeCompare(b.name, undefined, {
          numeric: true,
          sensitivity: "base",
        }),
      );
  }, [entries, search, selection]);

  const selectFolder = useCallback((rootPath: string, directory: string) => {
    setSelection({ type: "location", rootPath, directory });
  }, []);

  const selectedEntry = useMemo(
    () => filtered.find((entry) => entry.id === selectedId) ?? null,
    [filtered, selectedId],
  );
  const hasSelectedEntry = selectedEntry !== null;
  useEffect(() => {
    if (!hasSelectedEntry) samplePreviewPlayer.stop();
  }, [hasSelectedEntry]);

  const handleAddFolder = useCallback(async () => {
    setError(null);
    try {
      const root = await window.composer.library.addRoot();
      if (!root) return;
      setSelection({ type: "location", rootPath: root.path, directory: "" });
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

  const handlePreview = useCallback(async (entry: SampleLibraryEntry) => {
    const requestId = previewRequestRef.current + 1;
    previewRequestRef.current = requestId;
    setSelectedId(entry.id);
    setError(null);
    try {
      const { data } = await window.composer.library.readFile(entry.id);
      if (previewRequestRef.current !== requestId) return;
      await samplePreviewPlayer.play(
        entry.id,
        data,
        mimeTypeForAudioExtension(entry.extension),
      );
    } catch (err) {
      if (previewRequestRef.current !== requestId) return;
      setError(errorMessage(err, "Preview failed."));
      samplePreviewPlayer.stop();
    }
  }, []);

  const handleDragStart = useCallback(
    (event: React.DragEvent<HTMLButtonElement>, entry: SampleLibraryEntry) => {
      event.dataTransfer.setData(LIBRARY_SAMPLE_MIME, entry.id);
      event.dataTransfer.setData("text/plain", entry.name);
      event.dataTransfer.effectAllowed = "copy";
    },
    [],
  );

  const activeKey = selectionKey(selection);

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
          onClick={() => void refresh(true)}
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
          <div className="editor-browser-chips">
            <BrowserFilterChip
              selected={activeKey === "all"}
              label="All"
              onClick={() => setSelection(ALL_SAMPLES)}
            />
            <BrowserFilterChip
              selected={activeKey === "kind:loop"}
              label="Loops"
              onClick={() => setSelection({ type: "kind", kind: "loop" })}
            />
            <BrowserFilterChip
              selected={activeKey === "kind:one-shot"}
              label="One-Shots"
              onClick={() => setSelection({ type: "kind", kind: "one-shot" })}
            />
            {SAMPLE_LIBRARY_INSTRUMENT_TAGS.map((tag) => (
              <BrowserFilterChip
                key={tag}
                selected={activeKey === `instrument:${tag}`}
                label={tag}
                onClick={() => setSelection({ type: "instrument", tag })}
              />
            ))}
          </div>
          {roots.length > 0 && (
            <ul className="editor-browser-locations" aria-label="Sample folders">
              {roots.map((root) => (
                <LocationBranch
                  key={root.path}
                  root={root}
                  entries={entries.filter((entry) => entry.rootPath === root.path)}
                  selectedKey={activeKey}
                  onSelect={selectFolder}
                  onRemove={(rootPath) => void handleRemoveRoot(rootPath)}
                />
              ))}
            </ul>
          )}
        </nav>

        <ScrollArea editor="loops">
          {roots.length === 0 && !loading ? (
            <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
              <p className="text-sm font-medium">Sample library</p>
              <p className="text-sm text-pretty text-muted-foreground">
                Add a folder of samples to browse, preview, and drag onto the grid.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleAddFolder()}
              >
                <FolderPlus size={14} />
                Add Sample Folder
              </Button>
            </div>
          ) : (
            <LoopBrowserList
              loading={loading}
              progress={scanProgress}
              filtered={filtered}
              search={search}
              selection={selection}
              selectedId={selectedEntry?.id ?? null}
              onDragStart={handleDragStart}
              onPreview={(entry) => void handlePreview(entry)}
            />
          )}
        </ScrollArea>
      </div>

      <BrowserPreview
        entry={selectedEntry}
        onPlay={(entry) => void handlePreview(entry)}
      />

      <footer className="editor-browser-footer">
        <span className="min-w-0 flex-1 truncate tabular-nums">
          {filtered.length.toLocaleString()}
          {truncated ? "+" : ""} Items
        </span>
        <Volume2 size={14} className="shrink-0 text-muted-foreground" aria-hidden />
        <div className="editor-browser-volume">
          <Slider
            value={[previewVolume]}
            min={0}
            max={1}
            step={0.01}
            aria-label="Preview volume"
            onValueChange={([volume]) => setPreviewVolume(volume)}
          />
        </div>
      </footer>
    </div>
  );
});
