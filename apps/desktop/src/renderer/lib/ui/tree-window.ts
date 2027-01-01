import { createVirtualizer } from "@ui-sdk/core";
import type { TreeRow } from "@ui-sdk/react/tree";

type Virtualizer = ReturnType<typeof createVirtualizer>;

/** The rows to draw, and how tall all of them are together. */
export interface TreeWindowView {
  rows: readonly { row: TreeRow; top: number }[];
  height: number;
}

/**
 * Picks the rows of a long tree that are in view, so only those are in the page.
 * The row that last had the focus stays too, as the keyboard starts from it.
 */
export function createTreeWindow(estimatedRowHeight: number) {
  let rows: readonly TreeRow[] = [];
  let focused: string | null = null;
  const listeners = new Set<() => void>();
  const indexOf = (value: string | null) => rows.findIndex(({ item }) => item.value === value);

  const virtualizer: Virtualizer = createVirtualizer({
    count: () => rows.length,
    key: (index) => rows[index]!.item.value,
    estimate: () => estimatedRowHeight,
    keep: () => (focused === null ? [] : [indexOf(focused)]),
    overscan: 8,
  });

  let view: TreeWindowView = { rows: [], height: 0 };
  const publish = () => {
    view = {
      rows: virtualizer.items().map(({ index, start }) => ({ row: rows[index]!, top: start })),
      height: virtualizer.size(),
    };
    for (const listener of listeners) listener();
  };
  virtualizer.subscribe(publish);

  return {
    view: () => view,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    setRows: (next: readonly TreeRow[]) => {
      rows = next;
      virtualizer.refresh();
      // The rows in view can be the same ones while the list below them is not.
      publish();
    },
    setFocused: (value: string) => {
      focused = value;
    },
    scrollTo: (value: string, align: "auto" | "start") =>
      virtualizer.scrollToIndex(indexOf(value), { align }),
    connect: virtualizer.connect,
    measure: virtualizer.measure,
  };
}

export type TreeWindow = ReturnType<typeof createTreeWindow>;
