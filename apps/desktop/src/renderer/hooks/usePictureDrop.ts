"use client";

import { useState, type DragEvent } from "react";

import { hasOnlyPictures } from "@/lib/agent/read-picture";

/** Takes pictures that are dropped on an element, and leaves other files to the editor. */
export function usePictureDrop(onFiles: (files: File[]) => void) {
  const [isPictureDrag, setIsPictureDrag] = useState(false);
  // Claimed with `preventDefault`, so that the editor doesn't import them into the song.
  const handleDrag = (event: DragEvent) => {
    if (!hasOnlyPictures(event.dataTransfer)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setIsPictureDrag(true);
  };
  const dropHandlers = {
    onDragEnter: handleDrag,
    onDragOver: handleDrag,
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsPictureDrag(false);
    },
    onDrop: (event: DragEvent) => {
      setIsPictureDrag(false);
      if (!hasOnlyPictures(event.dataTransfer)) return;
      event.preventDefault();
      onFiles([...event.dataTransfer.files]);
    },
  };
  return { isPictureDrag, dropHandlers };
}
