import type { ReactNode } from "react";

export function MoreLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} className="group inline-flex min-h-11 items-center gap-1.5">
      <span className="underline-offset-4 group-hover:underline">{children}</span>
      <span aria-hidden className="transition-[translate] duration-150 group-hover:translate-x-0.5">
        →
      </span>
    </a>
  );
}
