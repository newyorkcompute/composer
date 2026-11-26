"use client";

import * as React from "react";
import {
  Tabs as UiTabs,
  TabsList as UiTabsList,
  TabsPanel as UiTabsPanel,
  TabsTab as UiTabsTab,
  TabsTabIcon,
} from "@ui-sdk/react/tabs";

import { mergePartClassName } from "@/components/ui/merge-part-class-name";
import { cn } from "@/lib/utils";

const Tabs = UiTabs;

function TabsList({
  className,
  rail = false,
  ...props
}: React.ComponentProps<typeof UiTabsList> & { rail?: boolean }) {
  return (
    <UiTabsList
      className={mergePartClassName(
        cn(rail && "editor-rail-tabs"),
        className,
      )}
      {...props}
    />
  );
}

function TabsTab({
  className,
  rail = false,
  selected = false,
  ...props
}: React.ComponentProps<typeof UiTabsTab> & {
  rail?: boolean;
  selected?: boolean;
}) {
  return (
    <UiTabsTab
      className={mergePartClassName(
        cn(rail && "editor-rail-tab", selected && "is-selected"),
        className,
      )}
      {...props}
    />
  );
}

function TabsPanel({
  className,
  rail = false,
  ...props
}: React.ComponentProps<typeof UiTabsPanel> & { rail?: boolean }) {
  return (
    <UiTabsPanel
      className={mergePartClassName(
        cn(rail && "editor-rail-panel"),
        className,
      )}
      {...props}
    />
  );
}

export { Tabs, TabsList, TabsPanel, TabsTab, TabsTabIcon };
