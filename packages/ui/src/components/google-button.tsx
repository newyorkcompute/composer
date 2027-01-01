import type { ComponentProps } from "react"

import { Button } from "@composer/ui/components/button"
import { cn } from "@composer/ui/lib/utils"

/**
 * Its colors, logo and words follow Google's rules for this button.
 * `logo` is the address of `@composer/ui/google-logo.svg`, which each bundler gives in its own way.
 */
export function GoogleButton({
  logo,
  isOpening = false,
  className,
  ...props
}: Omit<ComponentProps<typeof Button>, "children" | "variant"> & { logo: string; isOpening?: boolean }) {
  return (
    <Button
      variant="ghost"
      className={cn(
        "gap-2.5 border-(--color-google-edge) bg-(--color-google-fill) text-(--color-google-text) hover:bg-[color-mix(in_oklab,var(--color-google-fill),var(--color-google-text)_8%)] hover:text-(--color-google-text) dark:hover:bg-[color-mix(in_oklab,var(--color-google-fill),var(--color-google-text)_8%)]",
        className
      )}
      {...props}
    >
      <img src={logo} alt="" className="size-5" />
      {isOpening ? "Opening Google…" : "Continue with Google"}
    </Button>
  )
}
