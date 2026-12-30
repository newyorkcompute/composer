"use client";

import * as React from "react";
import { Switch as UiSwitch, SwitchThumb as UiSwitchThumb } from "@ui-sdk/react/switch";

import { mergePartClassName } from "@composer/ui/lib/utils";

/** For a setting that takes effect at once. A choice in a form is a `Checkbox`. */
function Switch({
  className,
  ...props
}: Omit<React.ComponentProps<typeof UiSwitch>, "children">) {
  return (
    <UiSwitch
      className={mergePartClassName(
        "inline-flex h-5 w-8.5 shrink-0 items-center rounded-full border border-transparent bg-(--color-border-field) p-0.5 outline-none transition-[background-color] duration-150 ease-(--ease-out) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background data-checked:bg-primary data-disabled:cursor-not-allowed data-disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <UiSwitchThumb className="block size-3.5 rounded-full bg-background transition-[translate] duration-150 ease-(--ease-out) data-checked:translate-x-3.5 rtl:data-checked:-translate-x-3.5" />
    </UiSwitch>
  );
}

export { Switch };
