import * as React from "react";

import { cn } from "@/lib/utils";

function TrackMixButton({
  kind,
  className,
  ...props
}: React.ComponentProps<"button"> & { kind: "mute" | "solo" }) {
  return (
    <button
      type="button"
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
}: React.ComponentProps<"button"> & { active: boolean }) {
  return (
    <button
      type="button"
      className={cn("editor-track-fx-btn", active && "is-active", className)}
      {...props}
    />
  );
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
  TrackDevicesButton,
  TrackMixButton,
  TrackPanControl,
  TrackVolumeControl,
};
