"use client";

import * as React from "react";
import { Check } from "lucide-react";
import {
  Checkbox as UiCheckbox,
  CheckboxIndicator as UiCheckboxIndicator,
} from "@ui-sdk/react/checkbox";

import { mergePartClassName } from "@/components/ui/merge-part-class-name";

/** `plain` leaves out the box, for rows that show only a check mark. */
function Checkbox({
  className,
  plain = false,
  onCheckedChange,
  ...props
}: Omit<
  React.ComponentProps<typeof UiCheckbox>,
  "children" | "onCheckedChange"
> & {
  plain?: boolean;
  onCheckedChange?: (checked: boolean) => void;
}) {
  return (
    <UiCheckbox
      className={mergePartClassName(
        `inline-flex size-3.5 shrink-0 items-center justify-center outline-none disabled:cursor-not-allowed data-disabled:opacity-50${
          plain
            ? ""
            : " rounded-[3px] border border-muted-foreground bg-input/30 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground"
        }`,
        className,
      )}
      onCheckedChange={(checked) => onCheckedChange?.(checked === true)}
      {...props}
    >
      <UiCheckboxIndicator>
        <Check size={12} strokeWidth={2.5} aria-hidden />
      </UiCheckboxIndicator>
    </UiCheckbox>
  );
}

export { Checkbox };
