import * as React from "react"

import { cn } from "@/lib/utils"

function Input({
  className,
  type,
  mono = false,
  numeric = false,
  textSize,
  editor,
  inset,
  ...props
}: React.ComponentProps<"input"> & {
  mono?: boolean
  numeric?: boolean
  textSize?: "sm"
  editor?: "device-value" | "section-rename" | "track-rename"
  inset?: "start"
}) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
        mono && "font-mono",
        numeric && "tabular-nums",
        textSize === "sm" && "text-xs",
        inset === "start" && "ps-8 text-sm",
        editor === "device-value" && "editor-device-value-input",
        editor === "section-rename" && "editor-section-rename-input",
        editor === "track-rename" && "editor-track-rename-input",
        className
      )}
      {...props}
    />
  )
}

export { Input }
