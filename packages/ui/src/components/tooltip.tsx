"use client";

import * as React from "react";
import {
  Tooltip as UiTooltip,
  TooltipArrow as UiTooltipArrow,
  TooltipContent as UiTooltipContent,
  TooltipShortcut as UiTooltipShortcut,
  TooltipTrigger as UiTooltipTrigger,
} from "@ui-sdk/react/tooltip";

import { mergePartClassName } from "@composer/ui/lib/utils";

function Tooltip({
  delay = 300,
  ...props
}: React.ComponentProps<typeof UiTooltip>) {
  return <UiTooltip delay={delay} {...props} />;
}

const TooltipTrigger = UiTooltipTrigger;
const TooltipShortcut = UiTooltipShortcut;

function TooltipContent({
  className,
  sideOffset = 6,
  children,
  ...props
}: React.ComponentProps<typeof UiTooltipContent>) {
  return (
    <UiTooltipContent
      sideOffset={sideOffset}
      className={mergePartClassName(
        "z-50 m-0 inline-flex w-fit max-w-xs origin-(--transform-origin) items-center gap-1.5 rounded-md bg-foreground px-3 py-1.5 text-xs text-background shadow-(--shadow-floating) transition-[opacity,scale] duration-125 ease-(--ease-out) has-data-[slot=kbd]:pr-1.5 data-starting-style:scale-[0.98] data-starting-style:opacity-0 data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-ending-style:duration-75 data-instant:transition-none **:data-[slot=kbd]:relative **:data-[slot=kbd]:isolate **:data-[slot=kbd]:z-50 **:data-[slot=kbd]:rounded-sm",
        className,
      )}
      {...props}
    >
      {typeof children === "function" ? (
        (state) => (
          <>
            {children(state)}
            <UiTooltipArrow className="pointer-events-none size-2 rotate-45 rounded-[1px] bg-foreground data-[side=bottom]:-top-1 data-[side=left]:-right-1 data-[side=right]:-left-1 data-[side=top]:-bottom-1" />
          </>
        )
      ) : (
        <>
          {children}
          <UiTooltipArrow className="pointer-events-none size-2 rotate-45 rounded-[1px] bg-foreground data-[side=bottom]:-top-1 data-[side=left]:-right-1 data-[side=right]:-left-1 data-[side=top]:-bottom-1" />
        </>
      )}
    </UiTooltipContent>
  );
}

export { Tooltip, TooltipContent, TooltipShortcut, TooltipTrigger };
