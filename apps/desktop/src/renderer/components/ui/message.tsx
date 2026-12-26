import * as React from "react"

import { cn } from "@composer/ui/lib/utils"

function MessageGroup({
  className,
  spacing = "default",
  ...props
}: React.ComponentProps<"div"> & { spacing?: "default" | "tight" }) {
  return (
    <div
      data-slot="message-group"
      className={cn(
        "flex min-w-0 flex-col",
        spacing === "tight" ? "gap-1.5" : "gap-2",
        className,
      )}
      {...props}
    />
  )
}

function Message({
  className,
  align = "start",
  ...props
}: React.ComponentProps<"div"> & { align?: "start" | "end" }) {
  return (
    <div
      data-slot="message"
      data-align={align}
      className={cn(
        "group/message relative flex w-full min-w-0 gap-2 text-sm data-[align=end]:flex-row-reverse",
        className
      )}
      {...props}
    />
  )
}

function MessageAvatar({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="message-avatar"
      className={cn(
        "flex w-fit min-w-8 shrink-0 items-center justify-center self-end overflow-hidden rounded-full bg-muted group-has-data-[slot=message-footer]/message:-translate-y-8",
        className
      )}
      {...props}
    />
  )
}

function MessageContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="message-content"
      className={cn(
        "flex w-full min-w-0 flex-col gap-2.5 wrap-break-word group-data-[align=end]/message:*:data-slot:self-end",
        className
      )}
      {...props}
    />
  )
}

function MessageHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="message-header"
      className={cn(
        "flex max-w-full min-w-0 items-center px-3 text-xs font-medium text-muted-foreground group-has-data-[variant=ghost]/message:px-0",
        className
      )}
      {...props}
    />
  )
}

function MessageFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="message-footer"
      className={cn(
        "flex max-w-full min-w-0 items-center px-3 text-xs font-medium text-muted-foreground group-has-data-[variant=ghost]/message:px-0 group-data-[align=end]/message:justify-end",
        className
      )}
      {...props}
    />
  )
}

/** Buttons for one message. The space is kept, so nothing moves when they show. */
function MessageActions({
  className,
  alwaysVisible = false,
  ...props
}: React.ComponentProps<"div"> & { alwaysVisible?: boolean }) {
  return (
    <div
      data-slot="message-actions"
      className={cn(
        "-mx-1 flex items-center gap-0.5 transition-opacity duration-150 ease-[var(--ease-out)] motion-reduce:transition-none",
        !alwaysVisible &&
          "opacity-0 group-hover/message:opacity-100 focus-within:opacity-100",
        className
      )}
      {...props}
    />
  )
}

export {
  MessageActions,
  MessageGroup,
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
  MessageHeader,
}
