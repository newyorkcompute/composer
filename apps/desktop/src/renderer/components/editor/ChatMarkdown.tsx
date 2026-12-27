"use client";

import type { ReactNode } from "react";
import Markdown, { type Components, type Options } from "react-markdown";
import remarkGfm from "remark-gfm";

import { Button } from "@composer/ui/components/button";
import { spliceOpenPageSchema } from "@composer/desktop/shared/splice";

/**
 * No images, and links only to Splice's own pages, where the user can hear a sound
 * before spending a credit. A reply must not open other pages or load anything.
 */
const ALLOWED_ELEMENTS = [
  "a",
  "p", "strong", "em", "del", "code", "pre", "br", "ul", "ol", "li", "input",
  "h1", "h2", "h3", "h4", "h5", "h6",
  "table", "thead", "tbody", "tr", "th", "td",
];

/**
 * A table's first row at the end of the text, until the dash line is complete.
 * Markdown reads that as plain text with | marks. EOF finishes a delimiter row,
 * so a header-only table is already complete and must stay.
 */
const UNFINISHED_TABLE_START = /(?<!^\|.*\n)^\|.*(?:\n[|:\- ]*)?(?![^])/m;

const DELIMITER_CELL = /^\s*:?-+:?\s*$/;

function tableCells(line: string): string[] {
  let row = line.trim();
  if (row.startsWith("|")) row = row.slice(1);
  if (row.endsWith("|")) row = row.slice(0, -1);
  return row.split("|");
}

/** Header plus a delimiter GFM can already read, including at the end of the text. */
function isFinishedTableHead(block: string): boolean {
  const breakAt = block.indexOf("\n");
  if (breakAt < 0) return false;
  const delimiterCells = tableCells(block.slice(breakAt + 1));
  return (
    delimiterCells.length === tableCells(block.slice(0, breakAt)).length &&
    delimiterCells.every((cell) => DELIMITER_CELL.test(cell))
  );
}

function hideUnfinishedTableStart(markdown: string): string {
  return markdown.replace(UNFINISHED_TABLE_START, (block) =>
    isFinishedTableHead(block) ? block : "",
  );
}

const heading: Components["h1"] = ({ children }) => (
  <p className="font-medium">{children}</p>
);

function SpliceLink({ href, children }: { href?: string; children?: ReactNode }) {
  const page = spliceOpenPageSchema.safeParse(href);
  if (!page.success) return children;
  return (
    <Button
      type="button"
      variant="link"
      size="readout"
      className="-mx-1.5 inline text-start whitespace-normal wrap-anywhere"
      title="Open on splice.com"
      onClick={() => void window.composer.splice.openPage(page.data)}
    >
      {children}
    </Button>
  );
}

const COMPONENTS: Components = {
  a: ({ href, children }) => <SpliceLink href={href}>{children}</SpliceLink>,
  p: ({ children }) => <p className="whitespace-pre-wrap">{children}</p>,
  strong: ({ children }) => <strong className="font-medium">{children}</strong>,
  code: ({ children }) => (
    <code className="font-mono text-xs wrap-break-word whitespace-pre-wrap">
      {children}
    </code>
  ),
  ul: ({ children }) => <ul className="grid list-disc gap-1 ps-5">{children}</ul>,
  ol: ({ children, start }) => (
    <ol start={start} className="grid list-decimal gap-1 ps-5">
      {children}
    </ol>
  ),
  table: ({ children }) => (
    <div className="overflow-x-auto">
      <table className="w-max min-w-full border-collapse">{children}</table>
    </div>
  ),
  th: ({ children, style }) => (
    <th
      style={style}
      className="max-w-36 border-b border-border py-1 pe-3 text-start align-bottom font-medium wrap-break-word last:pe-0"
    >
      {children}
    </th>
  ),
  td: ({ children, style }) => (
    <td
      style={style}
      className="max-w-36 border-b border-border py-1 pe-3 align-top wrap-break-word last:pe-0"
    >
      {children}
    </td>
  ),
  // The only inputs are the boxes of a checklist.
  input: ({ checked }) => (checked ? "☑" : "☐"),
  h1: heading,
  h2: heading,
  h3: heading,
  h4: heading,
  h5: heading,
  h6: heading,
};

/** One tilde means "about", as in "~90 to ~95 BPM", and must not strike text out. */
const REMARK_PLUGINS: Options["remarkPlugins"] = [[remarkGfm, { singleTilde: false }]];

/** Assistant replies come as Markdown. */
export function ChatMarkdown({
  children,
  isStreaming = false,
}: {
  children: string;
  isStreaming?: boolean;
}) {
  return (
    <div className="grid gap-2 text-sm leading-relaxed">
      <Markdown
        remarkPlugins={REMARK_PLUGINS}
        allowedElements={ALLOWED_ELEMENTS}
        unwrapDisallowed
        components={COMPONENTS}
      >
        {isStreaming ? hideUnfinishedTableStart(children) : children}
      </Markdown>
    </div>
  );
}
