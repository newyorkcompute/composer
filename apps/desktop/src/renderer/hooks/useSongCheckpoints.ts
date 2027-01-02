"use client";

import { useCallback, useRef, useState, type RefObject } from "react";
import type { UIMessage } from "ai";

import { describeProjectChanges } from "@composer/song/describe-changes";
import { restoreTrack as withTrackRestored } from "@composer/song/restore-track";
import type { Project, ProjectStore, StoreAction } from "@composer/song";
import { planTrackRestores, type TrackEdit, type TrackRestore } from "@/lib/agent/track-edits";
import {
  MAX_UNDONE_CHANGES,
  UNDONE_CHECKPOINT_ID,
  type LoadedChat,
} from "../../shared/chat-file";

/** What the user took out by going back. */
export interface UndoneRequests {
  messages: UIMessage[];
  /** What that changed in the song, one line each. */
  changes: string[];
  /** Where the fresh starts were before that. */
  chatEndIds?: string[];
}

interface Checkpoints {
  ids: ReadonlySet<string>;
  undone: UndoneRequests | null;
  error: string | null;
}

const NO_CHECKPOINTS: Checkpoints = { ids: new Set(), undone: null, error: null };

function describeUndone(latest: Project, restored: Project): string[] {
  const changes = describeProjectChanges(latest, restored);
  const hidden = changes.length - MAX_UNDONE_CHANGES;
  return hidden > 0
    ? [...changes.slice(0, MAX_UNDONE_CHANGES), `and ${hidden} more`]
    : changes;
}

/**
 * Keeps the song as it was before each chat request, in the project's folder, so the
 * user can go back to it and return.
 */
export function useSongCheckpoints({
  storeRef,
  generationRef,
  dispatch,
  messages,
  setMessages,
  chatEndIds,
  setChatEndIds,
}: {
  storeRef: RefObject<ProjectStore>;
  generationRef: RefObject<number>;
  dispatch: (action: StoreAction) => void;
  messages: UIMessage[];
  setMessages: (messages: UIMessage[]) => void;
  chatEndIds: ReadonlySet<string>;
  setChatEndIds: (ids: ReadonlySet<string>) => void;
}) {
  const [{ ids, undone, error }, setCheckpoints] = useState(NO_CHECKPOINTS);
  const isRestoringRef = useRef(false);

  const reset = useCallback((loaded: LoadedChat | null) => {
    setCheckpoints({
      ids: new Set(loaded?.checkpointIds),
      undone: (loaded?.undone as UndoneRequests | undefined) ?? null,
      error: null,
    });
  }, []);

  /** Saves the song before a request with this id. Without it, the request can't be gone back to. */
  const save = useCallback(
    (id: string) => {
      void window.composer.chat
        .saveCheckpoint(id, storeRef.current.committed)
        .then(() => setCheckpoints((now) => ({ ...now, ids: new Set([...now.ids, id]) })))
        .catch(console.error);
    },
    [storeRef],
  );

  const forgetUndone = useCallback(
    () => setCheckpoints((now) => ({ ...now, undone: null, error: null })),
    [],
  );

  const clearError = useCallback(
    () => setCheckpoints((now) => ({ ...now, error: null })),
    [],
  );

  /** Resolves to whether the song changed. One at a time, and never into another project. */
  const restore = async (read: () => Promise<(() => void) | null>): Promise<boolean> => {
    if (isRestoringRef.current) return false;
    isRestoringRef.current = true;
    const generation = generationRef.current;
    try {
      const apply = await read();
      if (generation !== generationRef.current) return false;
      if (!apply) throw new Error("That version of the song is missing or damaged.");
      apply();
      return true;
    } catch (cause) {
      console.error("Could not restore the song:", cause);
      setCheckpoints((now) => ({ ...now, error: "Couldn’t restore that version of the song." }));
      return false;
    } finally {
      isRestoringRef.current = false;
    }
  };

  const goBack = (messageId: string) =>
    restore(async () => {
      const { chat } = window.composer;
      const index = messages.findIndex(({ id }) => id === messageId);
      const restored = await chat.loadCheckpoint(messageId);
      if (index < 0 || !restored) return null;
      // Going back twice still returns to where the user started.
      const latest = undone
        ? await chat.loadCheckpoint(UNDONE_CHECKPOINT_ID)
        : storeRef.current.committed;
      if (!latest) return null;
      if (!undone) await chat.saveCheckpoint(UNDONE_CHECKPOINT_ID, latest);
      return () => {
        dispatch({ type: "RESTORE_PROJECT", project: restored });
        setMessages(messages.slice(0, index));
        setCheckpoints((now) => ({
          ...now,
          undone: {
            messages: [...messages.slice(index), ...(undone?.messages ?? [])],
            changes: describeUndone(latest, restored),
            chatEndIds: undone ? undone.chatEndIds : [...chatEndIds],
          },
          error: null,
        }));
      };
    });

  const bringBack = () =>
    restore(async () => {
      const latest = await window.composer.chat.loadCheckpoint(UNDONE_CHECKPOINT_ID);
      if (!latest || !undone) return null;
      return () => {
        dispatch({ type: "RESTORE_PROJECT", project: latest });
        setMessages([...messages, ...undone.messages]);
        setChatEndIds(new Set(undone.chatEndIds));
        forgetUndone();
      };
    });

  /** What a request's reply did to these tracks, as far as it can be taken back. Null if that's not known. */
  const trackRestores = async (
    requestId: string,
    edits: readonly TrackEdit[],
  ): Promise<TrackRestore[] | null> => {
    const generation = generationRef.current;
    const then = await window.composer.chat.loadCheckpoint(requestId).catch(() => null);
    if (!then || generation !== generationRef.current) return null;
    return planTrackRestores(storeRef.current.committed, then, edits);
  };

  /** Puts one track back to before a request, as an edit like any other. */
  const restoreTrack = (requestId: string, trackId: string) =>
    restore(async () => {
      const then = await window.composer.chat.loadCheckpoint(requestId);
      if (!then) return null;
      const result = withTrackRestored(storeRef.current.committed, then, trackId);
      if ("problem" in result) return null;
      return () => {
        dispatch({ type: "RESTORE_PROJECT", project: result.project });
        clearError();
      };
    });

  /** What it restores was read before, so the chat must not change until it is done. */
  const isRestoring = useCallback(() => isRestoringRef.current, []);

  return {
    ids,
    undone,
    error,
    isRestoring,
    clearError,
    reset,
    save,
    forgetUndone,
    goBack,
    bringBack,
    trackRestores,
    restoreTrack,
  };
}
