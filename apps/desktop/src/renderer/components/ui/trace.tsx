"use client";

import * as React from "react";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@ui-sdk/react/collapsible";
import { ChevronRight } from "lucide-react";

import { mergePartClassName } from "@/components/ui/merge-part-class-name";
import { cn } from "@/lib/utils";

/* The steps an assistant takes. Adapted from the Trace component of shadcn/ui. */

const lineClassName = "flex min-h-5 w-full min-w-0 items-center gap-2 text-left text-xs text-muted-foreground";

function TraceLine({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="trace-line" className={cn(lineClassName, className)} {...props} />;
}

function TraceIcon({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="trace-icon"
      aria-hidden="true"
      className={cn("shrink-0 [&_svg]:size-3.5", className)}
      {...props}
    />
  );
}

function TraceTitle({
  className,
  running = false,
  ...props
}: React.ComponentProps<"span"> & { running?: boolean }) {
  return (
    <span
      data-slot="trace-title"
      className={cn("min-w-0 truncate", running && "shimmer", className)}
      {...props}
    />
  );
}

/** A short word after the title, such as how the step ended. */
function TraceStatus({
  className,
  tone,
  ...props
}: React.ComponentProps<"span"> & { tone?: "destructive" }) {
  return (
    <span
      data-slot="trace-status"
      className={cn("shrink-0", tone === "destructive" && "text-destructive", className)}
      {...props}
    />
  );
}

const TraceCollapsible = Collapsible;

/** A line that opens to show more. */
function TraceTrigger({
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof CollapsibleTrigger>, "children"> & {
  children: React.ReactNode;
}) {
  return (
    <CollapsibleTrigger
      data-slot="trace-trigger"
      className={mergePartClassName(
        cn(
          lineClassName,
          "group/trace-trigger cursor-pointer rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
        ),
        className,
      )}
      {...props}
    >
      {children}
      <ChevronRight
        aria-hidden="true"
        className="size-3.5 shrink-0 transition-transform duration-150 ease-[var(--ease-out)] group-aria-expanded/trace-trigger:rotate-90 motion-reduce:transition-none"
      />
    </CollapsibleTrigger>
  );
}

function TraceContent({ className, ...props }: React.ComponentProps<typeof CollapsiblePanel>) {
  return (
    <CollapsiblePanel
      data-slot="trace-content"
      className={mergePartClassName(
        "ms-1.5 mt-1 border-s border-border ps-3.5 text-xs wrap-break-word text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

export {
  TraceCollapsible,
  TraceContent,
  TraceIcon,
  TraceLine,
  TraceStatus,
  TraceTitle,
  TraceTrigger,
};
