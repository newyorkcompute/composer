import type * as React from "react"

import { cn } from "@composer/ui/lib/utils"

/** A shimmering shape where text or a picture is about to appear. What holds it says that it is loading. */
function Skeleton({ className, ...props }: Omit<React.ComponentProps<"span">, "children">) {
  return (
    <span
      data-slot="skeleton"
      aria-hidden
      className={cn("block shrink-0 rounded-md", className)}
      {...props}
    />
  )
}

export { Skeleton }
