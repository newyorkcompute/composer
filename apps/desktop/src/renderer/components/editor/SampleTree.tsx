import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type RefObject,
} from "react";
import {
  Tree,
  TreeItem,
  TreeItemIndicator,
  TreeItemLabel,
  type TreeItemData,
  type TreeProps,
} from "@ui-sdk/react/tree";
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
import { createTreeWindow, type TreeWindow } from "@/lib/ui/tree-window";
import {
  describeGeneratedSample,
  inferSampleKind,
  type SampleLibraryEntry,
} from "../../../shared/sample-library";

interface SampleNode extends TreeItemData {
  kind: "sample";
  entry: SampleLibraryEntry;
}

interface FolderNode extends TreeItemData {
  kind: "folder";
  title: string;
  /** Only the folders a person added can be removed. */
  removable: boolean;
  children: SampleTreeNode[];
}

export type SampleTreeNode = SampleNode | FolderNode;

export interface SampleRowActions {
  selectedId: string | null;
  onDragStart: (event: DragEvent<HTMLElement>, entry: SampleLibraryEntry) => void;
  onPreview: (entry: SampleLibraryEntry) => void;
}

/** Kept apart from the paths that name the folders. */
const sampleValue = (id: string) => `sample:${id}`;

export const sampleNode = (entry: SampleLibraryEntry): SampleNode => ({
  kind: "sample",
  value: sampleValue(entry.id),
  label: entry.name,
  entry,
});

interface SampleTreeRowData {
  value: string;
  node: SampleTreeNode;
  /** 1 for the outermost rows. */
  level: number;
}

/** The rows of the open folders, from top to bottom. */
function visibleRows(
  nodes: readonly SampleTreeNode[],
  openFolders: ReadonlySet<string>,
  level = 1,
): SampleTreeRowData[] {
  return nodes.flatMap((node) => [
    { value: node.value, node, level },
    ...(node.kind === "folder" && openFolders.has(node.value)
      ? visibleRows(node.children, openFolders, level + 1)
      : []),
  ]);
}

/** Most rows have this height. The others are measured once they are drawn. */
const ROW_HEIGHT = 24.4;

function SampleLabel({
  entry,
  onDragStart,
}: Pick<SampleRowActions, "onDragStart"> & { entry: SampleLibraryEntry }) {
  const kind = inferSampleKind(entry.relativePath);
  const Icon = entry.generated ? Sparkles : kind === "loop" ? Repeat : AudioWaveform;
  return (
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
  );
}

function FolderLabel({ folder, onRemove }: { folder: FolderNode; onRemove: () => void }) {
  return (
    <div className="editor-browser-location">
      <TreeItemLabel className="editor-browser-location-select" title={folder.title}>
        {({ expanded }) => {
          const FolderIcon = expanded ? FolderOpen : FolderClosed;
          return (
            <>
              <TreeItemIndicator className="editor-browser-location-arrow">
                <ChevronRight size={12} aria-hidden />
              </TreeItemIndicator>
              <FolderIcon size={14} aria-hidden />
              <span>{folder.label}</span>
            </>
          );
        }}
      </TreeItemLabel>
      {folder.removable && (
        // The tree would take Return and Space from the button.
        <span
          className="editor-browser-location-remove"
          onKeyDown={(event) => event.stopPropagation()}
        >
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Remove ${folder.label}`}
            onClick={onRemove}
          >
            <X size={10} />
          </Button>
        </span>
      )}
    </div>
  );
}

function SampleTreeRow({
  row: { node, level },
  index,
  top,
  isOpen,
  treeWindow,
  onDragStart,
  onRemoveFolder,
}: Pick<SampleRowActions, "onDragStart"> & {
  row: SampleTreeRowData;
  index: number;
  top: number;
  isOpen: boolean;
  treeWindow: TreeWindow<SampleTreeRowData>;
  onRemoveFolder?: (path: string) => void;
}) {
  return (
    <div
      ref={(element) => treeWindow.measure(index, element)}
      className="editor-browser-item"
      style={{ "--row-top": `${top}px`, "--folder-depth": level - 1 }}
    >
      {Array.from({ length: level - 1 }, (_, depth) => (
        <span
          key={depth}
          className="editor-browser-folder-line"
          style={{ "--folder-depth": depth }}
          aria-hidden
        />
      ))}
      <TreeItem
        value={node.value}
        label={node.label}
        onFocus={() => treeWindow.setFocused(node.value)}
      >
        {node.kind === "folder" ? (
          <FolderLabel folder={node} onRemove={() => onRemoveFolder?.(node.value)} />
        ) : (
          <SampleLabel entry={node.entry} onDragStart={onDragStart} />
        )}
      </TreeItem>
      {/* Beside the folder, as text inside it would be missing from its name. */}
      {isOpen && node.kind === "folder" && node.children.length === 0 && (
        <div className="editor-browser-folder-empty">No samples in this folder yet.</div>
      )}
    </div>
  );
}

/**
 * Samples and their folders. A library can list thousands, so only the rows in view are in
 * the page, one below the other. The tree still tells where each one belongs.
 */
export function SampleTree({
  nodes,
  expanded,
  onExpandedChange,
  revealRef,
  onRemoveFolder,
  selectedId,
  onDragStart,
  onPreview,
  ...props
}: SampleRowActions &
  Pick<TreeProps, "aria-label" | "className" | "onExpandedChange"> & {
    nodes: SampleTreeNode[];
    expanded: string[];
    /** The path of a folder to scroll to once it is here. */
    revealRef?: RefObject<string | null>;
    onRemoveFolder?: (path: string) => void;
  }) {
  const treeRef = useRef<HTMLDivElement>(null);
  const [treeWindow] = useState(() => createTreeWindow<SampleTreeRowData>(ROW_HEIGHT));
  const openFolders = useMemo(() => new Set(expanded), [expanded]);
  const rows = useMemo(() => visibleRows(nodes, openFolders), [nodes, openFolders]);
  const view = useSyncExternalStore(treeWindow.subscribe, treeWindow.view);

  useLayoutEffect(() => {
    const viewport = treeRef.current?.closest<HTMLElement>("[data-slot=scroll-area-viewport]");
    return viewport ? treeWindow.connect(viewport) : undefined;
  }, [treeWindow]);
  useLayoutEffect(() => treeWindow.setRows(rows), [treeWindow, rows]);

  useEffect(() => {
    const path = revealRef?.current;
    if (!revealRef || !path || !nodes.some(({ value }) => value === path)) return;
    revealRef.current = null;
    treeWindow.scrollTo(path, "start");
  }, [nodes, revealRef, treeWindow]);

  /** Plays the sample a person chose. Folders open by themselves. */
  const previewChosen = (value: string) => {
    const chosen = rows.find((row) => row.value === value)?.node;
    if (chosen?.kind !== "sample") return;
    // The first preview puts the player below the list, over the lowest rows.
    flushSync(() => onPreview(chosen.entry));
    treeWindow.scrollTo(value, "auto");
  };

  return (
    <Tree
      {...props}
      ref={treeRef}
      items={nodes}
      value={selectedId === null ? null : sampleValue(selectedId)}
      expanded={expanded}
      onExpandedChange={onExpandedChange}
      onHighlight={(value) => treeWindow.scrollTo(value, "auto")}
      onAction={previewChosen}
      style={{ "--rows-height": `${view.height}px` }}
    >
      {view.rows.map(({ row, index, top }) => (
        <SampleTreeRow
          key={row.value}
          row={row}
          index={index}
          top={top}
          isOpen={openFolders.has(row.value)}
          treeWindow={treeWindow}
          onDragStart={onDragStart}
          onRemoveFolder={onRemoveFolder}
        />
      ))}
    </Tree>
  );
}
