import * as React from "react";
import { Button as UiButton } from "@ui-sdk/react/button";

import { cn } from "@/lib/utils";

type EditorChromeButtonProps = Omit<
  React.ComponentProps<typeof UiButton>,
  "className"
> & { className?: string };

const EDITOR_BUTTON_CLASS = {
  "automation-row": "editor-track-automation-row",
  "browser-chip": "editor-browser-chip",
  "browser-disclose": "editor-browser-location-disclose",
  "browser-folder": "editor-browser-location-select",
  "detail-tab": "editor-detail-tab",
  device: "editor-device-button",
  "device-automate": "editor-device-automate",
  "device-power": "editor-device-button editor-device-power",
  "device-value": "editor-device-value",
  "device-reset": "editor-device-button editor-device-reset",
  "group-fold": "editor-group-fold",
  "master-name": "editor-master-volume-label",
  "row-select": "editor-track-select-overlay",
  "section-add": "editor-section-add",
  "transport-key":
    "editor-transport-readout-key-label text-muted-foreground transition-colors hover:text-foreground",
  "transport-tempo":
    "text-muted-foreground transition-colors hover:text-foreground",
} as const;

/** A button with one of the editor's own looks. Use `Button` for the standard ones. */
function EditorButton({
  editor,
  active = false,
  className,
  ...props
}: EditorChromeButtonProps & {
  editor: keyof typeof EDITOR_BUTTON_CLASS;
  active?: boolean;
}) {
  return (
    <UiButton
      className={cn(EDITOR_BUTTON_CLASS[editor], active && "is-selected", className)}
      {...props}
    />
  );
}

/** The look of a row in the track list. */
function trackHeaderClassName({
  selected = false,
  dragging = false,
  inaudible = false,
  grouped = false,
  density,
}: {
  selected?: boolean;
  dragging?: boolean;
  inaudible?: boolean;
  grouped?: boolean;
  density?: "compact" | "default" | "spacious";
}) {
  return cn(
    "editor-track-header",
    selected && "is-selected",
    dragging && "is-dragging",
    inaudible && "is-inaudible",
    grouped && "is-grouped",
    density === "compact" && "is-row-compact",
    density === "spacious" && "is-row-spacious",
  );
}

function TrackMixButton({
  kind,
  className,
  ...props
}: EditorChromeButtonProps & { kind: "mute" | "solo" }) {
  return (
    <UiButton
      className={cn(
        "editor-track-ms-btn",
        kind === "mute" ? "is-mute" : "is-solo",
        className,
      )}
      {...props}
    />
  );
}

function TrackDevicesButton({
  active,
  className,
  ...props
}: EditorChromeButtonProps & { active: boolean }) {
  return (
    <UiButton
      className={cn("editor-track-fx-btn", active && "is-active", className)}
      {...props}
    />
  );
}

function TrackPluginButton({ className, ...props }: EditorChromeButtonProps) {
  return <UiButton className={cn("editor-track-plugin-btn", className)} {...props} />;
}

function TrackVolumeControl({
  dragging = false,
  className,
  ...props
}: React.ComponentProps<"div"> & { dragging?: boolean }) {
  return (
    <div
      className={cn(
        "editor-track-volume-control",
        dragging && "is-dragging",
        className,
      )}
      {...props}
    />
  );
}

function TrackPanControl({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("editor-track-pan-knob", className)} {...props} />;
}

function ClipEdgeHandle({
  zone,
  className,
  ...props
}: React.ComponentProps<"span"> & { zone: "loop" | "trim" }) {
  return (
    <span
      className={cn(
        "editor-clip-edge-handle",
        zone === "loop"
          ? "editor-clip-edge-handle--loop"
          : "editor-clip-edge-handle--trim",
        className,
      )}
      {...props}
    />
  );
}

export {
  ClipEdgeHandle,
  EditorButton,
  trackHeaderClassName,
  TrackDevicesButton,
  TrackPluginButton,
  TrackMixButton,
  TrackPanControl,
  TrackVolumeControl,
};
