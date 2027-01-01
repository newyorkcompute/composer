import { createVirtualizer } from "@ui-sdk/core";

type Virtualizer = ReturnType<typeof createVirtualizer>;

/** The rows to draw, and how tall all of them are together. */
interface TreeWindowView<Row> {
  rows: readonly { row: Row; index: number; top: number }[];
  height: number;
}

/**
 * Picks the rows of a long tree that are in view, so only those are in the page.
 * The row that last had the focus stays too, as the keyboard starts from it, and so does the
 * one below: in an open folder that is the first child, where the right arrow key goes.
 */
export function createTreeWindow<Row extends { value: string }>(estimatedRowHeight: number) {
  let rows: readonly Row[] = [];
  let focused: string | null = null;
  const listeners = new Set<() => void>();
  const indexOf = (value: string | null) => rows.findIndex((row) => row.value === value);

  const virtualizer: Virtualizer = createVirtualizer({
    count: () => rows.length,
    key: (index) => rows[index]!.value,
    estimate: () => estimatedRowHeight,
    keep: () => {
      const index = indexOf(focused);
      return [index, index + 1].filter((kept) => index >= 0 && kept < rows.length);
    },
    overscan: 8,
  });

  let view: TreeWindowView<Row> = { rows: [], height: 0 };
  const publish = () => {
    view = {
      rows: virtualizer.items().map(({ index, start }) => ({ row: rows[index]!, index, top: start })),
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
    setRows: (next: readonly Row[]) => {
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

export type TreeWindow<Row extends { value: string }> = ReturnType<typeof createTreeWindow<Row>>;
