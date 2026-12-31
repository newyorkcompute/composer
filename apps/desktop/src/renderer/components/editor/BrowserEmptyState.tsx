import type { ReactNode } from "react";

/** What a list in the sample sidebar is for, and what to do next, while it has little or nothing. */
export function BrowserEmptyState({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  /** The buttons. */
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
      <div className="grid max-w-full gap-1">
        <p className="text-sm font-medium text-balance wrap-anywhere">{title}</p>
        {description && (
          <p className="text-sm text-pretty text-muted-foreground">{description}</p>
        )}
      </div>
      {children}
    </div>
  );
}
