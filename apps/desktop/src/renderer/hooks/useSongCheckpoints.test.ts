// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import type { UIMessage } from "ai";
import { useLayoutEffect, useReducer, useRef, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DEMO_PROJECT, createInitialStore, projectReducer, type Project } from "@composer/song";
import { useSongCheckpoints } from "./useSongCheckpoints";

const files = new Map<string, Project>();
const request = (id: string): UIMessage => ({
  id,
  role: "user",
  parts: [{ type: "text", text: id }],
});

function useSong() {
  const [store, dispatch] = useReducer(projectReducer, DEMO_PROJECT, createInitialStore);
  const [messages, setMessages] = useState<UIMessage[]>([]);
  const storeRef = useRef(store);
  useLayoutEffect(() => {
    storeRef.current = store;
  });
  const generationRef = useRef(1);
  const [chatEndIds, setChatEndIds] = useState<ReadonlySet<string>>(new Set());
  const checkpoints = useSongCheckpoints({
    storeRef,
    generationRef,
    dispatch,
    messages,
    setMessages,
    chatEndIds,
    setChatEndIds,
  });
  return { chatEndIds, setChatEndIds, store, dispatch, messages, setMessages, generationRef, checkpoints };
}

/** A song where the first request set the tempo to 90, and the second to 100. */
async function songWithTwoRequests() {
  const { result } = renderHook(useSong);
  for (const [id, tempo] of [["first", 90], ["second", 100]] as const) {
    await act(async () => result.current.checkpoints.save(id));
    act(() => {
      result.current.setMessages([...result.current.messages, request(id)]);
      result.current.dispatch({ type: "SET_TEMPO", tempo });
    });
  }
  const read = () => ({
    tempo: result.current.store.committed.tempo,
    messages: result.current.messages.map(({ id }) => id),
    undone: result.current.checkpoints.undone?.messages.map(({ id }) => id),
  });
  return { result, read };
}

describe("useSongCheckpoints", () => {
  beforeEach(() => {
    files.clear();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    Object.assign(window, {
      composer: {
        chat: {
          saveCheckpoint: vi.fn(async (id: string, project: Project) => {
            files.set(id, structuredClone(project));
          }),
          loadCheckpoint: vi.fn(async (id: string) => files.get(id) ?? null),
        },
      },
    });
  });

  it.each([
    { change: "the earlier chat was returned to", before: ["first"], after: [] },
    { change: "a new chat was started", before: [], after: ["first"] },
  ])("brings messages back into their own chat after $change", async ({ before, after }) => {
    const { result } = await songWithTwoRequests();
    act(() => result.current.setChatEndIds(new Set(before)));
    await act(() => result.current.checkpoints.goBack("second"));
    act(() => result.current.setChatEndIds(new Set(after)));
    await act(() => result.current.checkpoints.bringBack());
    expect(result.current.messages.map(({ id }) => id)).toEqual(["first", "second"]);
    expect([...result.current.chatEndIds]).toEqual(before);
  });

  it("goes back step by step, and returns to where the user started", async () => {
    const { result, read } = await songWithTwoRequests();
    expect([...result.current.checkpoints.ids]).toEqual(["first", "second"]);

    await act(() => result.current.checkpoints.goBack("second"));
    expect(read()).toEqual({ tempo: 90, messages: ["first"], undone: ["second"] });
    expect(result.current.checkpoints.undone?.changes).toEqual(["Tempo 100 → 90 BPM"]);

    await act(() => result.current.checkpoints.goBack("first"));
    expect(read()).toEqual({
      tempo: DEMO_PROJECT.tempo,
      messages: [],
      undone: ["first", "second"],
    });
    expect(result.current.checkpoints.undone?.changes).toEqual([
      `Tempo 100 → ${DEMO_PROJECT.tempo} BPM`,
    ]);

    await act(() => result.current.checkpoints.bringBack());
    expect(read()).toEqual({ tempo: 100, messages: ["first", "second"], undone: undefined });
  });

  it("goes back in one edit that undo reverses, keeping the song's name", async () => {
    const { result, read } = await songWithTwoRequests();
    act(() => result.current.dispatch({ type: "RENAME_PROJECT", name: "Renamed" }));
    await act(() => result.current.checkpoints.goBack("first"));
    expect(result.current.store.committed.name).toBe("Renamed");
    act(() => result.current.dispatch({ type: "UNDO" }));
    expect(read().tempo).toBe(100);
  });

  it("leaves everything alone when the saved song is gone", async () => {
    const { result, read } = await songWithTwoRequests();
    const before = read();
    files.delete("second");
    await act(() => result.current.checkpoints.goBack("second"));
    expect(read()).toEqual(before);
    expect(result.current.checkpoints.error).toMatch(/Couldn’t restore/);
  });

  it("does not put an old song into a project opened meanwhile", async () => {
    const { result, read } = await songWithTwoRequests();
    const before = read();
    await act(async () => {
      const goingBack = result.current.checkpoints.goBack("second");
      result.current.generationRef.current = 2;
      await goingBack;
    });
    expect(read()).toEqual(before);
  });

  describe("restoring one track", () => {
    const [first, second] = DEMO_PROJECT.tracks;
    const pan = (trackId: string) => ({ type: "SET_TRACK_PAN", trackId, pan: 0.5 }) as const;
    const edits = [{ id: first!.id, kind: "edited" as const, state: "x" }];

    async function songWithTwoPans() {
      const song = await songWithTwoRequests();
      act(() => song.result.current.dispatch(pan(first!.id)));
      act(() => song.result.current.dispatch(pan(second!.id)));
      const pans = () => song.result.current.store.committed.tracks.slice(0, 2).map((track) => track.pan);
      return { ...song, pans };
    }

    it("leaves the rest of the song and the chat, and is one undo step", async () => {
      const { result, read, pans } = await songWithTwoPans();
      const before = read();
      expect(await result.current.checkpoints.trackRestores("second", edits)).toEqual([
        expect.objectContaining({ trackId: first!.id, name: first!.name, canRestore: true }),
      ]);
      await act(async () => {
        expect(await result.current.checkpoints.restoreTrack("second", first!.id)).toBe(true);
      });
      expect(pans()).toEqual([first!.pan, 0.5]);
      expect(read()).toEqual(before);
      expect(await result.current.checkpoints.trackRestores("second", edits)).toEqual([]);
      act(() => result.current.dispatch({ type: "UNDO" }));
      expect(pans()).toEqual([0.5, 0.5]);
    });

    it("changes nothing when the saved song is gone or another one was opened", async () => {
      const { result, pans } = await songWithTwoPans();
      files.delete("first");
      expect(await result.current.checkpoints.trackRestores("first", edits)).toBeNull();
      await act(() => result.current.checkpoints.restoreTrack("first", first!.id));
      expect(result.current.checkpoints.error).toMatch(/Couldn’t restore/);
      await act(async () => {
        const listing = result.current.checkpoints.trackRestores("second", edits);
        const restoring = result.current.checkpoints.restoreTrack("second", first!.id);
        result.current.generationRef.current = 2;
        expect(await listing).toBeNull();
        expect(await restoring).toBe(false);
      });
      expect(pans()).toEqual([0.5, 0.5]);
      expect(result.current.checkpoints.error).not.toBeNull();
      await act(() => result.current.checkpoints.restoreTrack("second", first!.id));
      expect(result.current.checkpoints.error).toBeNull();
    });
  });
});
