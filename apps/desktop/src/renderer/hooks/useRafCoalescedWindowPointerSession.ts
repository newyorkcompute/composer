"use client";

import { useCallback, useEffect, useRef } from "react";
import {
  createWindowPointerSession,
  type WindowPointerSession,
  type WindowPointerSessionOptions,
} from "@/lib/editor/window-pointer-session";

/** Imperative holder mirroring the hook's ref lifecycle — testable without renderHook. */
export function createWindowPointerSessionHolder() {
  let current: WindowPointerSession | null = null;

  return {
    beginSession(opts: WindowPointerSessionOptions) {
      current?.dispose();
      current = createWindowPointerSession(opts);
      return current;
    },
    dispose() {
      current?.dispose();
      current = null;
    },
  };
}

export type WindowPointerSessionHolder = ReturnType<
  typeof createWindowPointerSessionHolder
>;

export function useRafCoalescedWindowPointerSession() {
  const holderRef = useRef<WindowPointerSessionHolder | null>(null);
  if (holderRef.current === null) {
    holderRef.current = createWindowPointerSessionHolder();
  }

  const beginSession = useCallback((opts: WindowPointerSessionOptions) => {
    return holderRef.current!.beginSession(opts);
  }, []);

  useEffect(() => {
    const holder = holderRef.current;
    return () => {
      holder?.dispose();
    };
  }, []);

  return beginSession;
}
