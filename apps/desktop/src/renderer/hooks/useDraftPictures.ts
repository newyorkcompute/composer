"use client";

import { useCallback, useState } from "react";

import { MAX_MESSAGE_PICTURES, type ChatPicture } from "@composer/assistant/chat-pictures";
import { readPicture } from "@/lib/agent/read-picture";
import { errorMessage } from "@/lib/ipc-error-message";

const TOO_MANY = `You can send ${MAX_MESSAGE_PICTURES} pictures with a message.`;

interface Draft {
  pictures: ChatPicture[];
  error: string | null;
}

/** Keeps each picture once, and says so if there are too many. The first ones stay. */
function draftOf(pictures: readonly ChatPicture[]): Draft {
  const unique = [...new Map(pictures.map((picture) => [picture.url, picture])).values()];
  return {
    pictures: unique.slice(0, MAX_MESSAGE_PICTURES),
    error: unique.length > MAX_MESSAGE_PICTURES ? TOO_MANY : null,
  };
}

/** The pictures that go with the message in the chat box. */
export function useDraftPictures() {
  const [draft, setDraft] = useState<Draft>({ pictures: [], error: null });
  const [reading, setReading] = useState(0);

  const addFiles = async (files: readonly File[]) => {
    if (files.length === 0) return;
    if (draft.pictures.length >= MAX_MESSAGE_PICTURES) {
      setDraft((now) => ({ ...now, error: TOO_MANY }));
      return;
    }
    setReading((count) => count + 1);
    const results = await Promise.allSettled(files.slice(0, MAX_MESSAGE_PICTURES).map(readPicture));
    const read = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
    const failed = results.find((result) => result.status === "rejected");
    setDraft((now) => {
      const { pictures, error } = draftOf([...now.pictures, ...read]);
      if (failed) return { pictures, error: errorMessage(failed.reason, "Couldn’t open that picture.") };
      return { pictures, error: files.length > MAX_MESSAGE_PICTURES ? TOO_MANY : error };
    });
    setReading((count) => count - 1);
  };

  const remove = useCallback(
    (gone: readonly ChatPicture[]) =>
      setDraft(({ pictures }) =>
        draftOf(pictures.filter(({ url }) => !gone.some((picture) => picture.url === url))),
      ),
    [],
  );

  return {
    ...draft,
    /** A message sent now would go without a picture that is still being read. */
    isReading: reading > 0,
    clearError: () => setDraft((now) => ({ ...now, error: null })),
    addFiles,
    /** Puts back those of an earlier message, before any that are in the box. */
    restore: (earlier: readonly ChatPicture[]) =>
      setDraft((now) => draftOf([...earlier, ...now.pictures])),
    /** Like `restore`, but only if they all fit. Returns whether they did. */
    restoreAll: (earlier: readonly ChatPicture[]) => {
      const next = draftOf([...earlier, ...draft.pictures]);
      setDraft(next.error ? { ...draft, error: next.error } : next);
      return next.error === null;
    },
    remove,
  };
}

export type DraftPictures = ReturnType<typeof useDraftPictures>;
