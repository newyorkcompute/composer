import { useEffect, useRef, useState, type DragEvent, type RefObject } from "react";
import { Tree, TreeGroup, TreeItem, TreeItemIndicator, TreeItemLabel } from "@ui-sdk/react/tree";
import { flushSync } from "react-dom";
import {
  AudioWaveform,
  ChevronRight,
  Folder as FolderClosed,
  FolderOpen,
  Repeat,
  Sparkles,
  X,
} from "lucide-react";

import { Button } from "@composer/ui/components/button";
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
  onDragStart: (event: DragEvent<HTMLElement>, entry: SampleLibraryEntry) => void;
  onPreview: (entry: SampleLibraryEntry) => void;
}

/** Kept apart from the paths that name the folders. */
const sampleValue = (id: string) => `sample:${id}`;

function SampleItem({
  entry,
  onDragStart,
}: Pick<SampleRowActions, "onDragStart"> & { entry: SampleLibraryEntry }) {
  const kind = inferSampleKind(entry.relativePath);
  const Icon = entry.generated ? Sparkles : kind === "loop" ? Repeat : AudioWaveform;
  return (
    <TreeItem value={sampleValue(entry.id)} label={entry.name}>
      <TreeItemLabel
        className="editor-browser-row"
        draggable
        onDragStart={(event) => onDragStart(event, entry)}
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
      </TreeItemLabel>
    </TreeItem>
  );
}

/** Plays the sample a person chose. Folders open by themselves. */
function previewChosen(
  entries: Iterable<SampleLibraryEntry>,
  onPreview: SampleRowActions["onPreview"],
  tree: HTMLElement | null,
  value: string,
) {
  for (const entry of entries) {
    if (sampleValue(entry.id) !== value) continue;
    // The first preview puts the player below the list, over the lowest rows.
    flushSync(() => onPreview(entry));
    tree?.querySelector("[data-slot=tree-label][data-selected]")?.scrollIntoView({ block: "nearest" });
    return;
  }
}

/** Samples in a plain list, without their folders. */
export function SampleRows({
  entries,
  selectedId,
  onDragStart,
  onPreview,
}: SampleRowActions & { entries: readonly SampleLibraryEntry[] }) {
  const treeRef = useRef<HTMLDivElement>(null);
  return (
    <Tree
      ref={treeRef}
      className="editor-browser-rows"
      aria-label="Samples"
      value={selectedId === null ? null : sampleValue(selectedId)}
      onAction={(value) => previewChosen(entries, onPreview, treeRef.current, value)}
    >
      {entries.map((entry) => (
        <SampleItem key={entry.id} entry={entry} onDragStart={onDragStart} />
      ))}
    </Tree>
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

interface Folder {
  key: string;
  name: string;
  contents: SampleFolderContents;
}

function foldersInside({ key, contents }: Folder): Folder[] {
  return contents.folders.map((folder) => ({
    key: `${key}/${folder.name}`,
    name: folder.name,
    contents: folder,
  }));
}

function openFolderKeys(folders: Folder[], disclosure: FolderDisclosure, isRoot = true): string[] {
  return folders.flatMap((folder) =>
    disclosure.isOpen(folder.key, isRoot)
      ? [folder.key, ...openFolderKeys(foldersInside(folder), disclosure, false)]
      : [],
  );
}

function* samplesInside({ folders, files }: SampleFolderContents): Generator<SampleLibraryEntry> {
  yield* files;
  for (const folder of folders) yield* samplesInside(folder);
}

function FolderItem({
  folder,
  title,
  onDragStart,
  onRemove,
}: Pick<SampleRowActions, "onDragStart"> & {
  folder: Folder;
  title: string;
  onRemove?: () => void;
}) {
  const { key, name, contents } = folder;
  const empty = contents.folders.length === 0 && contents.files.length === 0;
  return (
    <TreeItem value={key} label={name} data-folder={key}>
      <div className="editor-browser-location">
        <TreeItemLabel className="editor-browser-location-select" title={title}>
          {({ expanded }) => {
            const FolderIcon = expanded ? FolderOpen : FolderClosed;
            return (
              <>
                <TreeItemIndicator className="editor-browser-location-arrow">
                  <ChevronRight size={12} aria-hidden />
                </TreeItemIndicator>
                <FolderIcon size={14} aria-hidden />
                <span>{name}</span>
              </>
            );
          }}
        </TreeItemLabel>
        {onRemove && (
          // The tree would take Return and Space from the button.
          <span
            className="editor-browser-location-remove"
            onKeyDown={(event) => event.stopPropagation()}
          >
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
      <TreeGroup className="editor-browser-folder-tree">
        {foldersInside(folder).map((inner) => (
          <FolderItem key={inner.key} folder={inner} title={inner.name} onDragStart={onDragStart} />
        ))}
        {contents.files.map((entry) => (
          <SampleItem key={entry.id} entry={entry} onDragStart={onDragStart} />
        ))}
        {empty && <div className="editor-browser-folder-empty">No samples in this folder yet.</div>}
      </TreeGroup>
    </TreeItem>
  );
}

/** Each folder with its own samples inside it. */
export function SampleFolderTree({
  roots,
  disclosure,
  revealRootRef,
  onRemoveRoot,
  selectedId,
  onDragStart,
  onPreview,
}: SampleRowActions & {
  roots: readonly SampleTreeRoot[];
  disclosure: FolderDisclosure;
  /** The path of a folder to scroll to once it is here. */
  revealRootRef: RefObject<string | null>;
  onRemoveRoot: (rootPath: string) => void;
}) {
  const treeRef = useRef<HTMLDivElement>(null);
  const folders = roots.map(({ path, name, contents }) => ({ key: path, name, contents }));
  const expanded = openFolderKeys(folders, disclosure);

  useEffect(() => {
    const path = revealRootRef.current;
    if (path === null) return;
    const row = [...(treeRef.current?.children ?? [])].find(
      (child) => child instanceof HTMLElement && child.dataset.folder === path,
    );
    if (!row) return;
    revealRootRef.current = null;
    row.scrollIntoView({ block: "start" });
  }, [revealRootRef, roots]);

  return (
    <Tree
      ref={treeRef}
      className="editor-browser-locations"
      aria-label="Sample folders"
      value={selectedId === null ? null : sampleValue(selectedId)}
      expanded={expanded}
      onExpandedChange={(next) => {
        const open = new Set(next);
        for (const key of open.symmetricDifference(new Set(expanded))) {
          disclosure.setOpen(key, open.has(key));
        }
      }}
      onAction={(value) =>
        previewChosen(
          roots.flatMap(({ contents }) => [...samplesInside(contents)]),
          onPreview,
          treeRef.current,
          value,
        )
      }
    >
      {folders.map((folder, index) => {
        const { removable, path } = roots[index]!;
        return (
          <FolderItem
            key={folder.key}
            folder={folder}
            title={removable ? path : folder.name}
            onDragStart={onDragStart}
            onRemove={removable ? () => onRemoveRoot(path) : undefined}
          />
        );
      })}
    </Tree>
  );
}
