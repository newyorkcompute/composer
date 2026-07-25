"use client";

import { useCallback, useEffect, useRef } from "react";
import {
  createWindowPointerSession,
  type WindowPointerSession,
  type WindowPointerSessionOptions,
} from "@/lib/editor/window-pointer-session";

export function useRafCoalescedWindowPointerSession() {
  const sessionRef = useRef<WindowPointerSession | null>(null);

  const beginSession = useCallback((opts: WindowPointerSessionOptions) => {
    sessionRef.current?.dispose();
    const session = createWindowPointerSession(opts);
    sessionRef.current = session;
    return session;
  }, []);

  useEffect(() => {
    return () => {
      sessionRef.current?.dispose();
      sessionRef.current = null;
    };
  }, []);

  return beginSession;
}
