import { useMemo, useState, type RefObject } from "react";

import { sampleNode, SampleTree, type SampleRowActions, type SampleTreeNode } from "./SampleTree";
import type { SampleFolderContents, SampleLibraryEntry } from "../../../shared/sample-library";

export interface SampleTreeRoot {
  path: string;
  name: string;
  removable: boolean;
  contents: SampleFolderContents;
}

const NO_FOLDERS: string[] = [];

/** Samples in a plain list, without their folders. */
export function SampleRows({
  entries,
  ...actions
}: SampleRowActions & { entries: readonly SampleLibraryEntry[] }) {
  const nodes = useMemo(() => entries.map(sampleNode), [entries]);
  return (
    <SampleTree
      className="editor-browser-samples"
      aria-label="Samples"
      nodes={nodes}
      expanded={NO_FOLDERS}
      {...actions}
    />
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

function countSamples({ folders, files }: SampleFolderContents): number {
  return folders.reduce((count, folder) => count + countSamples(folder), files.length);
}

function nodesInside(key: string, { folders, files }: SampleFolderContents): SampleTreeNode[] {
  return [
    ...folders.map((folder): SampleTreeNode => {
      const innerKey = `${key}/${folder.name}`;
      return {
        kind: "folder",
        value: innerKey,
        label: folder.name,
        title: folder.name,
        removable: false,
        count: countSamples(folder).toLocaleString(),
        children: nodesInside(innerKey, folder),
      };
    }),
    ...files.map(sampleNode),
  ];
}

function openFolderKeys(
  nodes: readonly SampleTreeNode[],
  disclosure: FolderDisclosure,
  isRoot = true,
): string[] {
  return nodes.flatMap((node) =>
    node.kind === "folder" && disclosure.isOpen(node.value, isRoot)
      ? [node.value, ...openFolderKeys(node.children, disclosure, false)]
      : [],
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
  const nodes = useMemo(
    () =>
      roots.map(({ path, name, removable, contents }): SampleTreeNode => ({
        kind: "folder",
        value: path,
        label: name,
        title: removable ? path : name,
        removable,
        count: countSamples(contents).toLocaleString(),
        children: nodesInside(path, contents),
      })),
    [roots],
  );
  const expanded = openFolderKeys(nodes, disclosure);

  return (
    <SampleTree
      className="editor-browser-locations"
      aria-label="Sample folders"
      nodes={nodes}
      expanded={expanded}
      onExpandedChange={(next) => {
        const open = new Set(next);
        for (const key of open.symmetricDifference(new Set(expanded))) {
          disclosure.setOpen(key, open.has(key));
        }
      }}
      revealRef={revealRootRef}
      onRemoveFolder={onRemoveRoot}
      {...actions}
    />
  );
}
