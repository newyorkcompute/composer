"use client";

import * as React from "react";
import { Separator as UiSeparator } from "@ui-sdk/react/separator";

import { mergePartClassName } from "@/components/ui/merge-part-class-name";

function Separator({
  className,
  orientation = "horizontal",
  decorative = true,
  ...props
}: React.ComponentProps<typeof UiSeparator>) {
  return (
    <UiSeparator
      decorative={decorative}
      orientation={orientation}
      className={mergePartClassName(
        "shrink-0 bg-border data-horizontal:h-px data-horizontal:w-full data-vertical:w-px data-vertical:self-stretch",
        className,
      )}
      {...props}
    />
  );
}

export { Separator };
