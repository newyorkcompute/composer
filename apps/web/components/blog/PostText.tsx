import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import { PostPicture } from "./PostPicture";

/** How wide the text and its pictures get. */
export const POST_SIZES = "(min-width: 760px) 720px, 100vw";

const COMPONENTS: Components = {
  // The heading above footnotes comes with an id and a class that hides it.
  h2: ({ id, className = "section-title mt-6", children }) => (
    <h2 id={id} className={className}>
      {children}
    </h2>
  ),
  h3: ({ children }) => <h3 className="mt-3 text-xl font-medium">{children}</h3>,
  a: ({ node: _node, children, ...props }) => (
    <a {...props} className="underline underline-offset-4 transition-colors hover:text-muted-foreground">
      {children}
    </a>
  ),
  strong: ({ children }) => <strong className="font-medium">{children}</strong>,
  ul: ({ children }) => <ul className="grid list-disc gap-2 ps-6">{children}</ul>,
  ol: ({ start, children }) => (
    <ol start={start} className="grid list-decimal gap-2 ps-6">
      {children}
    </ol>
  ),
  blockquote: ({ children }) => (
    <blockquote className="grid gap-5 border-s-2 ps-5 text-muted-foreground">{children}</blockquote>
  ),
  code: ({ children }) => <code className="font-mono text-[0.9em]">{children}</code>,
  pre: ({ children }) => (
    // It scrolls, so the keyboard has to reach it.
    <pre tabIndex={0} className="overflow-x-auto rounded-xl bg-card p-5 text-base">
      {children}
    </pre>
  ),
  hr: () => <hr className="my-3" />,
  table: ({ children }) => (
    <div tabIndex={0} role="region" aria-label="Table" className="overflow-x-auto">
      <table className="w-full text-start text-base">{children}</table>
    </div>
  ),
  th: ({ style, children }) => (
    <th style={style} className="border-b py-3 pe-5 text-start font-medium">
      {children}
    </th>
  ),
  td: ({ style, children }) => (
    <td style={style} className="border-b py-3 pe-5 align-top">
      {children}
    </td>
  ),
  img: ({ src, alt = "" }) => (
    <PostPicture
      name={String(src)}
      alt={alt}
      sizes={POST_SIZES}
      className="h-auto w-full rounded-xl border"
    />
  ),
};

export function PostText({ children }: { children: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5 text-lg leading-[1.6] text-pretty wrap-break-word">
      <Markdown remarkPlugins={[remarkGfm]} components={COMPONENTS}>
        {children}
      </Markdown>
    </div>
  );
}
