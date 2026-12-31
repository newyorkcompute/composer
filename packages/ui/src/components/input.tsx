"use client"

import * as React from "react"
import { Input as UiInput } from "@ui-sdk/react/input"

import { cn, mergePartClassName } from "@composer/ui/lib/utils"

function Input({
  className,
  type,
  mono = false,
  numeric = false,
  textSize,
  size,
  inset,
  ...props
}: Omit<React.ComponentProps<typeof UiInput>, "size"> & {
  mono?: boolean
  numeric?: boolean
  textSize?: "sm"
  /** For web pages. Big enough to touch, and smaller with a mouse. */
  size?: "xl"
  inset?: "start"
}) {
  return (
    <UiInput
      type={type}
      className={mergePartClassName(cn(
        "h-8 w-full min-w-0 rounded-lg border border-border-field bg-transparent px-2.5 py-1 text-base transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30 dark:disabled:bg-input/80 aria-invalid:focus-visible:ring-destructive/60 dark:aria-invalid:ring-destructive/40 dark:aria-invalid:focus-visible:ring-destructive/70",
        mono && "font-mono",
        numeric && "tabular-nums",
        textSize === "sm" && "text-xs",
        size === "xl" && "h-11 rounded-full px-4 pointer-fine:h-9 md:text-base",
        inset === "start" && "ps-8 text-sm",
      ), className)}
      {...props}
    />
  )
}

export { Input }
