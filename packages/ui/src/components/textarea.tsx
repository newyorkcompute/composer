"use client"

import * as React from "react"
import { Textarea as UiTextarea } from "@ui-sdk/react/textarea"

import { cn, mergePartClassName } from "@composer/ui/lib/utils"

function Textarea({
  className,
  bare = false,
  mono = false,
  ...props
}: React.ComponentProps<typeof UiTextarea> & { bare?: boolean; mono?: boolean }) {
  return (
    <UiTextarea
      className={mergePartClassName(cn(
        "flex field-sizing-content min-h-16 w-full rounded-lg border border-border-field bg-transparent px-2.5 py-2 text-base transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30 dark:disabled:bg-input/80 aria-invalid:focus-visible:ring-destructive/60 dark:aria-invalid:ring-destructive/40 dark:aria-invalid:focus-visible:ring-destructive/70",
        // For a box around it that draws the border and the focus ring.
        bare &&
          "rounded-none border-0 text-sm focus-visible:ring-0 disabled:bg-transparent dark:bg-transparent dark:disabled:bg-transparent",
        mono && "resize-none font-mono text-xs leading-relaxed md:text-xs",
      ), className)}
      {...props}
    />
  )
}

export { Textarea }
