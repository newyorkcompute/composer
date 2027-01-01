"use client";

import { useState, type DragEvent, type RefObject } from "react";

import {
  draggedChatFiles,
  readChatFiles,
  type ChatFiles,
  type ChatFilesKind,
} from "@/lib/agent/chat-files";

interface UseChatFileDropOptions {
  onPictures: (files: File[]) => void;
  onAudioFile: (file: File) => void;
  promptRef: RefObject<HTMLTextAreaElement | null>;
}

/** Takes files for a message that are dropped on an element, and leaves others to the editor. */
export function useChatFileDrop({ onPictures, onAudioFile, promptRef }: UseChatFileDropOptions) {
  const [draggedFiles, setDraggedFiles] = useState<ChatFilesKind | null>(null);
  const takeFiles = (taken: ChatFiles) => {
    if (taken.kind === "audio") onAudioFile(taken.file);
    else onPictures(taken.files);
    promptRef.current?.focus();
  };
  // Claimed with `preventDefault`, so that the editor doesn't import them into the song.
  const handleDrag = (event: DragEvent) => {
    const kind = draggedChatFiles(event.dataTransfer);
    if (!kind) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setDraggedFiles(kind);
  };
  const dropHandlers = {
    onDragEnter: handleDrag,
    onDragOver: handleDrag,
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDraggedFiles(null);
    },
    onDrop: (event: DragEvent) => {
      setDraggedFiles(null);
      const files = readChatFiles(event.dataTransfer);
      if (!files) return;
      event.preventDefault();
      takeFiles(files);
    },
  };
  return { draggedFiles, dropHandlers, takeFiles };
}
