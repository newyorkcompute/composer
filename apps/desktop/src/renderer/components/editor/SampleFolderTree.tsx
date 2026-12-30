import { useEffect, useRef, useState, type DragEvent, type RefObject } from "react";
import { flushSync } from "react-dom";
import {
  AudioWaveform,
  ChevronRight,
  Folder,
  FolderOpen,
  Repeat,
  Sparkles,
  X,
} from "lucide-react";

import { EditorButton } from "@/components/ui/editor-chrome";
import { Button } from "@composer/ui/components/button";
import { cn } from "@composer/ui/lib/utils";
import {
  describeGeneratedSample,
  inferSampleKind,
  type SampleFolderContents,
  type SampleLibraryEntry,
} from "../../../shared/sample-library";

export interface SampleTreeRoot {
  path: string;
  name: string;
  removable: boolean;
  contents: SampleFolderContents;
}

export interface SampleRowActions {
  selectedId: string | null;
  onDragStart: (event: DragEvent<HTMLButtonElement>, entry: SampleLibraryEntry) => void;
  onPreview: (entry: SampleLibraryEntry) => void;
}

function SampleFileRow({
  entry,
  selectedId,
  onDragStart,
  onPreview,
}: SampleRowActions & { entry: SampleLibraryEntry }) {
  const selected = entry.id === selectedId;
  const kind = inferSampleKind(entry.relativePath);
  const Icon = entry.generated ? Sparkles : kind === "loop" ? Repeat : AudioWaveform;
  const preview = (row: HTMLElement) => {
    // The first preview puts the player below the list, over the lowest rows.
    flushSync(() => onPreview(entry));
    row.scrollIntoView({ block: "nearest" });
  };
  return (
    <li>
      {/* eslint-disable-next-line no-restricted-syntax -- dragged onto the timeline */}
      <button
        type="button"
        className={cn("editor-browser-row", selected && "is-selected")}
        draggable
        onDragStart={(event) => onDragStart(event, entry)}
        onClick={(event) => preview(event.currentTarget)}
        aria-pressed={selected}
        title={`${entry.name}\n${entry.relativePath}\nClick to preview. Drag onto the grid.`}
      >
        <Icon size={14} className="editor-browser-file-icon" aria-hidden />
        <span className="editor-browser-row-name">
          {entry.name}
          {entry.generated && (
            <span className="editor-browser-row-detail">
              {describeGeneratedSample(entry.generated)}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

/** Samples in a plain list, without their folders. */
export function SampleRows({
  entries,
  ...actions
}: SampleRowActions & { entries: readonly SampleLibraryEntry[] }) {
  return (
    <ul className="editor-browser-rows" aria-label="Samples">
      {entries.map((entry) => (
        <SampleFileRow key={entry.id} entry={entry} {...actions} />
      ))}
    </ul>
  );
}

export interface FolderDisclosure {
  isOpen: (folderKey: string, isRoot: boolean) => boolean;
  setOpen: (folderKey: string, open: boolean) => void;
}

/**
 * Which folders are open. Kept for each filter, so clearing a search brings back the folders
 * that were open before it. `filterKey` is empty when every sample is shown.
 */
export function useFolderDisclosure(filterKey: string): FolderDisclosure {
  const [openByView, setOpenByView] = useState<Record<string, boolean>>({});
  const viewKey = (folderKey: string) => `${filterKey}\n${folderKey}`;
  return {
    // A filter opens every folder that has a match.
    isOpen: (folderKey, isRoot) => openByView[viewKey(folderKey)] ?? (isRoot || filterKey !== ""),
    setOpen: (folderKey, open) =>
      setOpenByView((current) => ({ ...current, [viewKey(folderKey)]: open })),
  };
}

function FolderBranch({
  folderKey,
  name,
  title,
  contents,
  isRoot = false,
  disclosure,
  actions,
  onRemove,
}: {
  folderKey: string;
  name: string;
  title: string;
  contents: SampleFolderContents;
  isRoot?: boolean;
  disclosure: FolderDisclosure;
  actions: SampleRowActions;
  onRemove?: () => void;
}) {
  const open = disclosure.isOpen(folderKey, isRoot);
  const FolderIcon = open ? FolderOpen : Folder;
  const empty = contents.folders.length === 0 && contents.files.length === 0;
  return (
    <li data-folder={folderKey}>
      <div className="editor-browser-location">
        <EditorButton
          editor="browser-folder"
          aria-expanded={open}
          aria-label={`${name} folder`}
          title={title}
          onClick={() => disclosure.setOpen(folderKey, !open)}
        >
          <ChevronRight size={12} className={cn(open && "is-open")} aria-hidden />
          <FolderIcon size={14} aria-hidden />
          <span>{name}</span>
        </EditorButton>
        {onRemove && (
          <span className="editor-browser-location-remove">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Remove ${name}`}
              onClick={onRemove}
            >
              <X size={10} />
            </Button>
          </span>
        )}
      </div>
      {open && (
        <ul className="editor-browser-folder-tree" aria-label={`Inside ${name}`}>
          {contents.folders.map((folder) => (
            <FolderBranch
              key={folder.name}
              folderKey={`${folderKey}/${folder.name}`}
              name={folder.name}
              title={folder.name}
              contents={folder}
              disclosure={disclosure}
              actions={actions}
            />
          ))}
          {contents.files.map((entry) => (
            <SampleFileRow key={entry.id} entry={entry} {...actions} />
          ))}
          {empty && (
            <li className="editor-browser-folder-empty">No samples in this folder yet.</li>
          )}
        </ul>
      )}
    </li>
  );
}

/** Each folder with its own samples inside it. */
export function SampleFolderTree({
  roots,
  disclosure,
  revealRootRef,
  onRemoveRoot,
  ...actions
}: SampleRowActions & {
  roots: readonly SampleTreeRoot[];
  disclosure: FolderDisclosure;
  /** The path of a folder to scroll to once it is here. */
  revealRootRef: RefObject<string | null>;
  onRemoveRoot: (rootPath: string) => void;
}) {
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const path = revealRootRef.current;
    if (path === null) return;
    const row = [...(listRef.current?.children ?? [])].find(
      (child) => child instanceof HTMLElement && child.dataset.folder === path,
    );
    if (!row) return;
    revealRootRef.current = null;
    row.scrollIntoView({ block: "start" });
  }, [revealRootRef, roots]);

  return (
    <ul ref={listRef} className="editor-browser-locations" aria-label="Sample folders">
      {roots.map((root) => (
        <FolderBranch
          key={root.path}
          folderKey={root.path}
          name={root.name}
          title={root.removable ? root.path : root.name}
          contents={root.contents}
          isRoot
          disclosure={disclosure}
          actions={actions}
          onRemove={root.removable ? () => onRemoveRoot(root.path) : undefined}
        />
      ))}
    </ul>
  );
}
