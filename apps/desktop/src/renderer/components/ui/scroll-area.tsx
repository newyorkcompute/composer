"use client";

import * as React from "react";
import {
  ScrollArea as UiScrollArea,
  ScrollAreaContent as UiScrollAreaContent,
  ScrollAreaCorner as UiScrollAreaCorner,
  ScrollAreaScrollbar as UiScrollAreaScrollbar,
  ScrollAreaThumb as UiScrollAreaThumb,
  ScrollAreaViewport as UiScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";

import { mergePartClassName } from "@/components/ui/merge-part-class-name";

type ScrollAreaProps = Omit<
  React.ComponentProps<typeof UiScrollArea>,
  "children"
> & {
  children?: React.ReactNode;
  editor?: "loops";
};

function ScrollArea({ className, children, editor, ...props }: ScrollAreaProps) {
  return (
    <UiScrollArea
      className={mergePartClassName(
        editor === "loops"
          ? "editor-loop-browser-list relative overflow-hidden"
          : "relative overflow-hidden",
        className,
      )}
      {...props}
    >
      <UiScrollAreaViewport className="size-full rounded-[inherit] transition-[color,box-shadow] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-1">
        <UiScrollAreaContent>{children}</UiScrollAreaContent>
      </UiScrollAreaViewport>
      <ScrollBar />
      <UiScrollAreaCorner />
    </UiScrollArea>
  );
}

function ScrollBar({
  className,
  orientation = "vertical",
  ...props
}: React.ComponentProps<typeof UiScrollAreaScrollbar>) {
  return (
    <UiScrollAreaScrollbar
      orientation={orientation}
      className={mergePartClassName(
        "flex touch-none p-px opacity-0 transition-[color,background-color,opacity] select-none data-visible:opacity-100 data-horizontal:h-2.5 data-horizontal:flex-row data-horizontal:border-t data-horizontal:border-t-transparent data-vertical:w-2.5 data-vertical:flex-col data-vertical:border-l data-vertical:border-l-transparent",
        className,
      )}
      {...props}
    >
      <UiScrollAreaThumb className="relative rounded-full bg-border data-dragging:bg-muted-foreground" />
    </UiScrollAreaScrollbar>
  );
}

export { ScrollArea, ScrollBar };
