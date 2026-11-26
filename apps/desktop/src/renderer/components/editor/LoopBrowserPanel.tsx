"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AudioWaveform,
  FolderPlus,
  FolderOpen,
  LoaderCircle,
  MoreHorizontal,
  RefreshCw,
  Search,
  Volume2,
  X,
} from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Slider } from "@/components/ui/slider";
import {
  mimeTypeForAudioExtension,
  samplePreviewPlayer,
} from "@/lib/audio/sample-preview";
import { cn } from "@/lib/utils";
import {
  filterSampleLibraryEntries,
  LIBRARY_SAMPLE_MIME,
  SAMPLE_LIBRARY_INSTRUMENT_TAGS,
  type SampleLibraryEntry,
  type SampleLibraryInstrumentTag,
  type SampleLibraryRoot,
} from "../../../shared/sample-library";

type InstrumentFilter = SampleLibraryInstrumentTag | "All";

function emptySamplesMessage(search: string, instrument: InstrumentFilter): string {
  const trimmed = search.trim();
  if (trimmed) {
    const filterHint = instrument === "All" ? "" : " or instrument filter";
    return `No samples match “${trimmed}”. Try a different search${filterHint}.`;
  }
  if (instrument === "All") {
    return "No samples in these folders yet. Add a folder or refresh the library.";
  }
  return `No ${instrument} samples in these folders.`;
}

function SampleFoldersPopover({
  open,
  onOpenChange,
  roots,
  onRefresh,
  onAddFolder,
  onRemoveRoot,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roots: readonly SampleLibraryRoot[];
  onRefresh: () => void;
  onAddFolder: () => void;
  onRemoveRoot: (rootPath: string) => void;
}) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
        aria-label="Manage sample folders"
      >
        <MoreHorizontal size={14} aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-2">
        <div className="mb-2 flex items-center justify-between gap-2 px-1">
          <PopoverTitle className="text-xs font-medium text-muted-foreground">
            Folders
          </PopoverTitle>
          <div className="flex gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="Refresh library"
              onClick={onRefresh}
            >
              <RefreshCw size={12} />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="Add sample folder"
              onClick={onAddFolder}
            >
              <FolderPlus size={12} />
            </Button>
          </div>
        </div>
        <ul className="grid gap-1">
          {roots.map((root) => (
            <li
              key={root.path}
              className="flex items-center gap-1 rounded-md p-1 text-xs"
            >
              <FolderOpen
                size={12}
                className="shrink-0 text-muted-foreground"
                aria-hidden
              />
              <span className="min-w-0 flex-1 truncate" title={root.path}>
                {root.name}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Remove ${root.name}`}
                onClick={() => onRemoveRoot(root.path)}
              >
                <X size={10} />
              </Button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

function LoopBrowserList({
  loading,
  filtered,
  search,
  instrument,
  selectedId,
  onDragStart,
  onPreview,
}: {
  loading: boolean;
  filtered: readonly SampleLibraryEntry[];
  search: string;
  instrument: InstrumentFilter;
  selectedId: string | null;
  onDragStart: (
    event: React.DragEvent<HTMLButtonElement>,
    entry: SampleLibraryEntry,
  ) => void;
  onPreview: (entry: SampleLibraryEntry) => void;
}) {
  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
        <LoaderCircle size={14} className="animate-spin" aria-hidden />
        Indexing samples…
      </div>
    );
  }
  if (filtered.length === 0) {
    return (
      <div className="px-4 py-10 text-center text-sm text-pretty text-muted-foreground">
        {emptySamplesMessage(search, instrument)}
      </div>
    );
  }
  return (
    <ul className="editor-loop-browser-rows" aria-label="Samples">
      {filtered.map((entry) => {
        const selected = entry.id === selectedId;
        return (
          <li key={entry.id}>
            <button
              type="button"
              className={cn(
                "editor-loop-browser-row",
                selected && "is-selected",
              )}
              draggable
              onDragStart={(event) => onDragStart(event, entry)}
              onClick={() => onPreview(entry)}
              aria-pressed={selected}
              title={`${entry.name}\n${entry.relativePath}`}
            >
              <AudioWaveform
                size={14}
                className="shrink-0 text-(--clip-audio)"
                aria-hidden
              />
              <span className="editor-loop-browser-row-text">
                <span className="editor-loop-browser-row-name">
                  {entry.name}
                </span>
                <span className="editor-loop-browser-row-path">
                  {entry.relativePath}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

export function LoopBrowserPanel({ active }: { active: boolean }) {
  const [roots, setRoots] = useState<SampleLibraryRoot[]>([]);
  const [entries, setEntries] = useState<SampleLibraryEntry[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [loadingRequest, setLoadingRequest] = useState<number | null>(0);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [instrument, setInstrument] = useState<InstrumentFilter>("All");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [previewVolume, setPreviewVolume] = useState(0.8);
  const [foldersOpen, setFoldersOpen] = useState(false);
  const previewRequestRef = useRef(0);
  const refreshRequestRef = useRef(0);
  const hasLoadedRef = useRef(false);
  const loading = loadingRequest !== null;

  const refresh = useCallback(async (force = false) => {
    const requestId = refreshRequestRef.current + 1;
    refreshRequestRef.current = requestId;
    setLoadingRequest(requestId);
    setError(null);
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
      if (refreshRequestRef.current === requestId) {
        setLoadingRequest(null);
      }
    }
  }, []);

  useEffect(() => {
    if (!active || hasLoadedRef.current) return;
    hasLoadedRef.current = true;
    void refresh(false);
  }, [active, refresh]);

  useEffect(() => {
    return () => {
      refreshRequestRef.current += 1;
    };
  }, []);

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

  const filtered = useMemo(
    () =>
      filterSampleLibraryEntries(entries, {
        instrument,
        search,
      }),
    [entries, instrument, search],
  );

  const handleAddFolder = useCallback(async () => {
    setError(null);
    try {
      const root = await window.composer.library.addRoot();
      if (!root) return;
      await refresh(true);
      setFoldersOpen(false);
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

  if (!loading && roots.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-4 py-8 text-center">
        <div className="grid max-w-sm gap-1">
          <p className="text-sm font-medium">Sample library</p>
          <p className="text-sm text-pretty text-muted-foreground">
            Add a folder of samples to browse, preview, and drag onto the arrangement.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void handleAddFolder()}
        >
          <FolderPlus size={14} />
          Add Sample Folder
        </Button>
        {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
      </div>
    );
  }

  return (
    <div className="editor-loop-browser">
      <div className="editor-loop-browser-filters">
        <div className="editor-loop-browser-chips" role="toolbar" aria-label="Instrument filters">
          {(["All", ...SAMPLE_LIBRARY_INSTRUMENT_TAGS] as const).map((tag) => (
            <Button
              key={tag}
              type="button"
              variant={instrument === tag ? "default" : "outline"}
              size="xs"
              className="h-auto rounded-md px-2 py-1 text-xs font-normal"
              aria-pressed={instrument === tag}
              onClick={() => setInstrument(tag)}
            >
              {tag}
            </Button>
          ))}
        </div>

        <div className="editor-loop-browser-search-row">
          <div className="relative min-w-0 flex-1">
            <Search
              size={14}
              className="pointer-events-none absolute top-1/2 start-2.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search samples"
              aria-label="Search samples"
              className="h-8 ps-8 text-sm"
            />
          </div>
          <SampleFoldersPopover
            open={foldersOpen}
            onOpenChange={setFoldersOpen}
            roots={roots}
            onRefresh={() => void refresh(true)}
            onAddFolder={() => void handleAddFolder()}
            onRemoveRoot={(rootPath) => void handleRemoveRoot(rootPath)}
          />
        </div>
      </div>

      {error && (
        <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-1.5 text-xs text-destructive" role="alert">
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

      <ScrollArea className="editor-loop-browser-list">
        <LoopBrowserList
          loading={loading}
          filtered={filtered}
          search={search}
          instrument={instrument}
          selectedId={selectedId}
          onDragStart={handleDragStart}
          onPreview={(entry) => void handlePreview(entry)}
        />
      </ScrollArea>

      <footer className="editor-loop-browser-footer">
        <Volume2 size={14} className="shrink-0 text-muted-foreground" aria-hidden />
        <Slider
          value={[previewVolume]}
          min={0}
          max={1}
          step={0.01}
          aria-label="Preview volume"
          className="min-w-0 flex-1"
          onValueChange={([volume]) => setPreviewVolume(volume)}
        />
        <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
          {filtered.length}
          {truncated ? "+" : ""} items
        </span>
      </footer>
    </div>
  );
}
