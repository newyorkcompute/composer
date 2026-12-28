"use client";

import * as React from "react";
import {
  MenuContent,
  MenuContextTrigger,
  MenuGroupLabel,
  MenuSubContent,
} from "@composer/ui/components/menu";
import {
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@composer/ui/components/popover";
import { trackHeaderClassName } from "@/components/ui/editor-chrome";
import { cn, mergePartClassName } from "@composer/ui/lib/utils";

/* Menus and popovers with the editor's own looks. */

/** A row in the track list. Right-clicking it opens the track's menu. */
function TrackHeaderMenuTrigger({
  className,
  selected,
  dragging,
  inaudible,
  grouped,
  dropTarget,
  density,
  ...props
}: React.ComponentProps<typeof MenuContextTrigger> &
  Parameters<typeof trackHeaderClassName>[0]) {
  return (
    <MenuContextTrigger
      className={mergePartClassName(
        trackHeaderClassName({ selected, dragging, inaudible, grouped, dropTarget, density }),
        className,
      )}
      {...props}
    />
  );
}

function TrackMenuContent({ className, ...props }: React.ComponentProps<typeof MenuContent>) {
  return (
    <MenuContent
      className={mergePartClassName("editor-track-context-menu", className)}
      {...props}
    />
  );
}

function TrackMenuSubContent({
  className,
  ...props
}: React.ComponentProps<typeof MenuSubContent>) {
  return (
    <MenuSubContent
      className={mergePartClassName("editor-track-context-menu", className)}
      {...props}
    />
  );
}

/** Heads a kind of track in the menu that adds one. */
function TrackKindLabel({ className, ...props }: React.ComponentProps<typeof MenuGroupLabel>) {
  return (
    <MenuGroupLabel
      className={mergePartClassName("editor-track-menu-heading", className)}
      {...props}
    />
  );
}

function AutomationPopoverTrigger({
  active,
  className,
  ...props
}: React.ComponentProps<typeof PopoverTrigger> & { active: boolean }) {
  return (
    <PopoverTrigger
      className={mergePartClassName(
        cn("editor-track-automation-btn editor-pressable", active && "is-active"),
        className,
      )}
      {...props}
    />
  );
}

function AutomationPopoverContent({
  className,
  ...props
}: React.ComponentProps<typeof PopoverContent>) {
  return (
    <PopoverContent
      className={mergePartClassName("editor-track-automation-popover", className)}
      {...props}
    />
  );
}

function AutomationPopoverTitle({
  className,
  ...props
}: React.ComponentProps<typeof PopoverTitle>) {
  return (
    <PopoverTitle
      className={mergePartClassName("editor-track-automation-title", className)}
      {...props}
    />
  );
}

function ProjectSettingsPopoverContent({
  className,
  ...props
}: React.ComponentProps<typeof PopoverContent>) {
  return (
    <PopoverContent
      className={mergePartClassName("editor-project-settings-popover", className)}
      {...props}
    />
  );
}

export {
  AutomationPopoverContent,
  AutomationPopoverTitle,
  AutomationPopoverTrigger,
  ProjectSettingsPopoverContent,
  TrackHeaderMenuTrigger,
  TrackKindLabel,
  TrackMenuContent,
  TrackMenuSubContent,
};
