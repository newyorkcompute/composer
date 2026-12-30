"use client";

import * as React from "react";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";

import { mergePartClassName } from "@composer/ui/lib/utils";

/** A few short choices next to each other, of which one can be picked. Needs an `aria-label`. */
function RadioChips<T extends string>({ className, ...props }: React.ComponentProps<typeof RadioGroup<T>>) {
  return <RadioGroup className={mergePartClassName("flex flex-wrap gap-1.5", className)} {...props} />;
}

function RadioChip({ className, ...props }: React.ComponentProps<typeof Radio>) {
  return (
    <Radio
      className={mergePartClassName(
        "inline-flex h-7 items-center rounded-lg border border-transparent bg-secondary px-2.5 text-xs font-medium text-muted-foreground transition-colors outline-none not-data-checked:hover:text-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground data-disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export { RadioChip, RadioChips };
