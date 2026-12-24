"use client";

import * as React from "react";
import {
  Tabs,
  TabsList as UiTabsList,
  TabsPanel as UiTabsPanel,
  TabsTab as UiTabsTab,
  TabsTabIcon as UiTabsTabIcon,
} from "@ui-sdk/react/tabs";

import { mergePartClassName } from "@/components/ui/merge-part-class-name";

/* Tabs as a sidebar: a column of names with icons, beside the page of the selected one. */

function TabsList({ className, ...props }: React.ComponentProps<typeof UiTabsList>) {
  return (
    <UiTabsList
      className={mergePartClassName("flex flex-col gap-0.5", className)}
      {...props}
    />
  );
}

function TabsTab({ className, ...props }: React.ComponentProps<typeof UiTabsTab>) {
  return (
    <UiTabsTab
      className={mergePartClassName(
        "flex min-h-8 w-full cursor-default items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[0.8125rem] font-medium text-muted-foreground outline-none select-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 aria-selected:bg-foreground/10 aria-selected:text-foreground",
        className,
      )}
      {...props}
    />
  );
}

function TabsTabIcon({ className, ...props }: React.ComponentProps<typeof UiTabsTabIcon>) {
  return (
    <UiTabsTabIcon
      className={mergePartClassName("shrink-0 [&_svg]:size-4", className)}
      {...props}
    />
  );
}

/** Each page scrolls by itself. */
function TabsPanel({ className, ...props }: React.ComponentProps<typeof UiTabsPanel>) {
  return (
    <UiTabsPanel
      className={mergePartClassName(
        "h-full overflow-y-auto overscroll-contain p-6 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset",
        className,
      )}
      {...props}
    />
  );
}

export { Tabs, TabsList, TabsPanel, TabsTab, TabsTabIcon };
