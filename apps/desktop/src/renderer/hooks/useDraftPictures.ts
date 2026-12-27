"use client";

import { useCallback, useState } from "react";

import { MAX_MESSAGE_PICTURES, type ChatPicture } from "@composer/assistant/chat-pictures";
import { readPicture } from "@/lib/agent/read-picture";
import { errorMessage } from "@/lib/ipc-error-message";

const TOO_MANY = `You can send ${MAX_MESSAGE_PICTURES} pictures with a message.`;

function merge(now: readonly ChatPicture[], more: readonly ChatPicture[]): ChatPicture[] {
  const added = more.filter(({ url }) => !now.some((picture) => picture.url === url));
  return [...now, ...added].slice(0, MAX_MESSAGE_PICTURES);
}

/** The pictures that go with the message in the chat box. */
export function useDraftPictures() {
  const [pictures, setPictures] = useState<ChatPicture[]>([]);
  const [reading, setReading] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const addFiles = async (files: readonly File[]) => {
    if (files.length === 0) return;
    const room = MAX_MESSAGE_PICTURES - pictures.length;
    setError(files.length > room ? TOO_MANY : null);
    setReading((count) => count + 1);
    const results = await Promise.allSettled(files.slice(0, room).map(readPicture));
    const read = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
    const failed = results.find((result) => result.status === "rejected");
    setPictures((now) => merge(now, read));
    if (failed) setError(errorMessage(failed.reason, "Couldn’t open that picture."));
    setReading((count) => count - 1);
  };

  const remove = useCallback(
    (gone: readonly ChatPicture[]) =>
      setPictures((now) => now.filter(({ url }) => !gone.some((picture) => picture.url === url))),
    [],
  );

  return {
    pictures,
    /** A message sent now would go without a picture that is still being read. */
    isReading: reading > 0,
    error,
    clearError: () => setError(null),
    addFiles,
    /** Puts back those of an earlier message. */
    add: (more: readonly ChatPicture[]) => setPictures((now) => merge(now, more)),
    remove,
  };
}

export type DraftPictures = ReturnType<typeof useDraftPictures>;
