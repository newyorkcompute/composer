"use client";

import { useCallback, useState } from "react";

import { MAX_MESSAGE_PICTURES, type ChatPicture } from "@composer/assistant/chat-pictures";
import { readPicture } from "@/lib/agent/read-picture";
import { errorMessage } from "@/lib/ipc-error-message";

const TOO_MANY = `You can send ${MAX_MESSAGE_PICTURES} pictures with a message.`;

interface Draft {
  key: string;
  pictures: ChatPicture[];
  reading: number;
  error: string | null;
}

const emptyDraft = (key: string): Draft => ({ key, pictures: [], reading: 0, error: null });

/** Keeps each picture once, and says so if there are too many. The first ones stay. */
function draftOf(key: string, reading: number, pictures: readonly ChatPicture[]): Draft {
  const unique = [...new Map(pictures.map((picture) => [picture.url, picture])).values()];
  return {
    key,
    reading,
    pictures: unique.slice(0, MAX_MESSAGE_PICTURES),
    error: unique.length > MAX_MESSAGE_PICTURES ? TOO_MANY : null,
  };
}

/** The pictures that go with the message in the chat box. */
export function useDraftPictures(sessionKey: string) {
  const [draft, setDraft] = useState(() => emptyDraft(sessionKey));
  const current = draft.key === sessionKey ? draft : emptyDraft(sessionKey);
  if (draft.key !== sessionKey) setDraft(current);

  const addFiles = async (files: readonly File[]) => {
    if (files.length === 0) return;
    const key = sessionKey;
    if (current.pictures.length >= MAX_MESSAGE_PICTURES) {
      setDraft((now) => (now.key === key ? { ...now, error: TOO_MANY } : now));
      return;
    }
    setDraft((now) => (now.key === key ? { ...now, reading: now.reading + 1 } : now));
    const results = await Promise.allSettled(files.slice(0, MAX_MESSAGE_PICTURES).map(readPicture));
    const read = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
    const failed = results.find((result) => result.status === "rejected");
    setDraft((now) => {
      if (now.key !== key) return now;
      const next = draftOf(key, now.reading - 1, [...now.pictures, ...read]);
      if (failed) return { ...next, error: errorMessage(failed.reason, "Couldn’t open that picture.") };
      return { ...next, error: files.length > MAX_MESSAGE_PICTURES ? TOO_MANY : next.error };
    });
  };

  const remove = useCallback(
    (gone: readonly ChatPicture[]) =>
      setDraft((now) =>
        draftOf(
          now.key,
          now.reading,
          now.pictures.filter(({ url }) => !gone.some((picture) => picture.url === url)),
        ),
      ),
    [],
  );

  return {
    pictures: current.pictures,
    error: current.error,
    /** A message sent now would go without a picture that is still being read. */
    isReading: current.reading > 0,
    clearError: () => setDraft((now) => ({ ...now, error: null })),
    addFiles,
    /** Puts back those of an earlier message, before any that are in the box. */
    restore: (earlier: readonly ChatPicture[]) =>
      setDraft((now) => draftOf(now.key, now.reading, [...earlier, ...now.pictures])),
    remove,
  };
}

export type DraftPictures = ReturnType<typeof useDraftPictures>;
