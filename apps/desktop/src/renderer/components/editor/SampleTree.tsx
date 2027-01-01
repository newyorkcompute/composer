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
  visibleTreeRows,
  type TreeItemData,
  type TreeProps,
  type TreeRow,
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
  entry: SampleLibraryEntry;
  children?: undefined;
}

interface FolderNode extends TreeItemData {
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
  value: sampleValue(entry.id),
  label: entry.name,
  entry,
});

/** The tree hands back the very objects it was given. */
const nodeOf = (row: TreeRow) => row.item as SampleTreeNode;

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
  row,
  top,
  expanded,
  treeWindow,
  onDragStart,
  onRemoveFolder,
}: Pick<SampleRowActions, "onDragStart"> & {
  row: TreeRow;
  top: number;
  expanded: boolean;
  treeWindow: TreeWindow;
  onRemoveFolder?: (path: string) => void;
}) {
  const { index, level } = row;
  const node = nodeOf(row);
  return (
    <TreeItem
      ref={(element: HTMLDivElement | null) => treeWindow.measure(index, element)}
      className="editor-browser-item"
      value={node.value}
      label={node.label}
      style={{ "--row-top": `${top}px` }}
      onFocus={() => treeWindow.setFocused(node.value)}
    >
      {Array.from({ length: level - 1 }, (_, depth) => (
        <span
          key={depth}
          className="editor-browser-folder-line"
          style={{ "--folder-depth": depth }}
          aria-hidden
        />
      ))}
      {node.children ? (
        <FolderLabel folder={node} onRemove={() => onRemoveFolder?.(node.value)} />
      ) : (
        <SampleLabel entry={node.entry} onDragStart={onDragStart} />
      )}
      {expanded && node.children?.length === 0 && (
        <div className="editor-browser-folder-empty">No samples in this folder yet.</div>
      )}
    </TreeItem>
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
  const [treeWindow] = useState(() => createTreeWindow(ROW_HEIGHT));
  const rows = useMemo(() => visibleTreeRows(nodes, expanded), [nodes, expanded]);
  const openFolders = new Set(expanded);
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
    const chosen = rows.map(nodeOf).find((node) => node.value === value);
    if (!chosen || chosen.children) return;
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
      {view.rows.map(({ row, top }) => (
        <SampleTreeRow
          key={row.item.value}
          row={row}
          top={top}
          expanded={openFolders.has(row.item.value)}
          treeWindow={treeWindow}
          onDragStart={onDragStart}
          onRemoveFolder={onRemoveFolder}
        />
      ))}
    </Tree>
  );
}
