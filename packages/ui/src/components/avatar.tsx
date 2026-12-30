"use client"

import * as React from "react"

import { cn } from "@composer/ui/lib/utils"

/** Decorative: whatever holds it names the person. Shows the first letter of `name` without a picture. */
function Avatar({
  picture,
  name,
  className,
  ...props
}: Omit<React.ComponentProps<"span">, "children"> & {
  picture?: string | null
  name: string
}) {
  const [brokenPicture, setBrokenPicture] = React.useState<string>()
  const hasPicture = Boolean(picture) && picture !== brokenPicture
  return (
    <span
      data-slot="avatar"
      aria-hidden
      className={cn(
        "flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full text-sm font-medium uppercase select-none",
        // Not behind a picture, where it would show as a dark edge.
        !hasPicture && "bg-primary text-primary-foreground",
        className,
      )}
      {...props}
    >
      {hasPicture ? (
        <img
          src={picture ?? undefined}
          alt=""
          // Google can refuse pictures that name another site as the referrer, and needn't know it.
          referrerPolicy="no-referrer"
          draggable={false}
          className="size-full object-cover"
          onError={() => setBrokenPicture(picture ?? undefined)}
        />
      ) : (
        [...name][0]
      )}
    </span>
  )
}

export { Avatar }
