"use client";

import type { ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";

import { Button } from "@composer/ui/components/button";
import { spliceOpenPageSchema } from "@composer/desktop/shared/splice";

/**
 * No images, and links only to Splice's own pages, where the user can hear a sound
 * before spending a credit. A reply must not open other pages or load anything.
 */
const ALLOWED_ELEMENTS = [
  "a",
  "p", "strong", "em", "code", "pre", "br", "ul", "ol", "li",
  "h1", "h2", "h3", "h4", "h5", "h6",
];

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
  h1: heading,
  h2: heading,
  h3: heading,
  h4: heading,
  h5: heading,
  h6: heading,
};

/** Assistant replies come as Markdown. */
export function ChatMarkdown({ children }: { children: string }) {
  return (
    <div className="grid gap-2 text-sm leading-relaxed">
      <Markdown
        allowedElements={ALLOWED_ELEMENTS}
        unwrapDisallowed
        components={COMPONENTS}
      >
        {children}
      </Markdown>
    </div>
  );
}
