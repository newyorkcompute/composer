import type { ReactNode } from "react";

import { TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace";

/** What the assistant is doing now. A small wave drifts where the check mark of a finished step goes. */
export function WorkingLine({ label, children }: { label: string; children?: ReactNode }) {
  return (
    <TraceLine>
      <TraceIcon>
        <span className="editor-working-wave">
          {/* Twice as wide as its box, and the halves are the same. */}
          <svg viewBox="0 0 28 14">
            <path d="M0 7q3.5-8.4 7 0t7 0 7 0 7 0" />
          </svg>
        </span>
      </TraceIcon>
      <TraceTitle>{label}</TraceTitle>
      {children}
    </TraceLine>
  );
}
