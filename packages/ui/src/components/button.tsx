import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { renderElement, type RenderProp } from "@ui-sdk/react/primitive"

import { cn } from "@composer/ui/lib/utils"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap outline-none select-none transition-[scale,background-color,border-color,color,opacity] duration-150 ease-[var(--ease-out)] focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 active:not-aria-[haspopup]:not-aria-[disabled=true]:scale-[0.96] disabled:pointer-events-none disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/80",
        outline:
          "border-border bg-background hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
        ghost:
          "hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50",
        destructive:
          "bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30 dark:focus-visible:ring-destructive/40",
        link: "text-primary underline-offset-4 hover:underline",
        suggestion:
          "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50",
        quiet:
          "text-muted-foreground hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50",
        "danger-quiet": "text-muted-foreground hover:text-destructive",
        readout:
          "max-w-full truncate bg-transparent font-mono text-xs font-normal text-muted-foreground hover:bg-muted hover:text-foreground",
      },
      size: {
        default:
          "h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8125rem] in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        // Big enough to touch, for web pages.
        xl: "h-12 gap-2 rounded-full px-5 text-base has-data-[icon=inline-end]:pr-4 has-data-[icon=inline-start]:pl-4",
        icon: "size-8",
        "icon-xs":
          "size-6 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-7 rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "size-9",
        chip: "h-auto gap-1 rounded-md px-2 py-1 text-xs font-normal",
        caption:
          "h-6 gap-1 rounded-md px-2 text-[0.6875rem] font-normal",
        zoom: "h-7 min-w-10 gap-1 px-1 font-mono text-[0.6875rem] font-normal tabular-nums",
        "icon-quiet": "size-6",
        readout: "h-auto gap-1 px-1.5 py-0.5",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  disabled,
  focusableWhenDisabled = false,
  "aria-disabled": ariaDisabled,
  onClick,
  render,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    focusableWhenDisabled?: boolean
    render?: RenderProp
  }) {
  const isAriaDisabled = Boolean(disabled && focusableWhenDisabled)
  const resolvedAriaDisabled = isAriaDisabled ? true : ariaDisabled
  const isBlocked =
    isAriaDisabled ||
    resolvedAriaDisabled === true ||
    resolvedAriaDisabled === "true"

  return renderElement(
    "button",
    {
      "data-slot": "button",
      "data-variant": variant,
      "data-size": size,
      "data-disabled": disabled || isBlocked ? "" : undefined,
      disabled: isAriaDisabled ? undefined : disabled,
      "aria-disabled": resolvedAriaDisabled,
      onClick: isBlocked
        ? (event: React.MouseEvent<HTMLButtonElement>) => {
            event.preventDefault()
          }
        : onClick,
      className: cn(buttonVariants({ variant, size, className })),
      ...props,
    },
    render,
  )
}

export { Button, buttonVariants }

type ButtonStyle = NonNullable<Parameters<typeof buttonVariants>[0]>
export type ButtonVariant = ButtonStyle["variant"]
export type ButtonSize = ButtonStyle["size"]
