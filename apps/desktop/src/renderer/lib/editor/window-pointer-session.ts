import { hasExceededDragThreshold } from "@/lib/editor/piano-roll-note-edit";

export type PointerClient = { clientX: number; clientY: number };

export type WindowPointerSessionOptions = {
  pointerId: number;
  startClient: PointerClient;
  captureTarget: HTMLElement;
  /** When false, window listeners still run but pointer capture is skipped. */
  capturePointer?: boolean;
  onMove?: (client: PointerClient, ctx: { didExceedThreshold: boolean }) => void;
  /** Called inside rAF after threshold exceeded (when coalesceMoves true). */
  onMoveCoalesced?: (client: PointerClient) => void;
  onUp?: (client: PointerClient, ctx: { didExceedThreshold: boolean }) => void;
  onCancel?: () => void;
  coalesceMoves?: boolean;
  moveListenerOptions?: AddEventListenerOptions;
};

export type WindowPointerSession = {
  dispose: () => void;
};

export type WindowPointerListenerHandlers = {
  move: (event: PointerEvent) => void;
  up: (event: PointerEvent) => void;
  cancel: (event: PointerEvent) => void;
  /** Keys pressed or let go meanwhile, before anything else gets them. */
  key?: (event: KeyboardEvent) => void;
};

/** Bind window listeners for a drag; returns a dispose function with matching removeEventListener calls. */
export function bindWindowPointerListeners(
  handlers: WindowPointerListenerHandlers,
  options?: { moveListenerOptions?: AddEventListenerOptions },
): () => void {
  const { moveListenerOptions } = options ?? {};
  window.addEventListener("pointermove", handlers.move, moveListenerOptions);
  window.addEventListener("pointerup", handlers.up);
  window.addEventListener("pointercancel", handlers.cancel);
  if (handlers.key) {
    window.addEventListener("keydown", handlers.key, { capture: true });
    window.addEventListener("keyup", handlers.key, { capture: true });
  }
  return () => {
    window.removeEventListener("pointermove", handlers.move, moveListenerOptions);
    window.removeEventListener("pointerup", handlers.up);
    window.removeEventListener("pointercancel", handlers.cancel);
    if (handlers.key) {
      window.removeEventListener("keydown", handlers.key, { capture: true });
      window.removeEventListener("keyup", handlers.key, { capture: true });
    }
  };
}

/** Window-level pointer capture with optional RAF-coalesced move callbacks. */
export function createWindowPointerSession(
  options: WindowPointerSessionOptions,
): WindowPointerSession {
  const {
    pointerId,
    startClient,
    captureTarget,
    capturePointer = true,
    onMove,
    onMoveCoalesced,
    onUp,
    onCancel,
    coalesceMoves = true,
    moveListenerOptions,
  } = options;

  let disposed = false;
  let thresholdExceeded = false;
  let pendingClient: PointerClient | null = null;
  let rafId: number | null = null;

  const cancelRaf = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const flushPending = () => {
    if (!pendingClient) return;
    const client = pendingClient;
    pendingClient = null;
    onMoveCoalesced?.(client);
  };

  const cleanup = ({
    flushPending: shouldFlush = false,
  }: { flushPending?: boolean } = {}) => {
    if (disposed) return;
    disposed = true;
    cancelRaf();
    unbind();
    if (shouldFlush && coalesceMoves) {
      flushPending();
    } else {
      pendingClient = null;
    }
  };

  const scheduleCoalesced = () => {
    if (!coalesceMoves || rafId !== null) return;

    rafId = requestAnimationFrame(() => {
      rafId = null;
      if (disposed) return;
      const client = pendingClient;
      pendingClient = null;
      if (client) {
        onMoveCoalesced?.(client);
      }
    });
  };

  const updateThreshold = (client: PointerClient) => {
    if (thresholdExceeded) return;
    const deltaXPx = client.clientX - startClient.clientX;
    const deltaYPx = client.clientY - startClient.clientY;
    if (hasExceededDragThreshold(deltaXPx, deltaYPx)) {
      thresholdExceeded = true;
    }
  };

  const handleMove = (event: PointerEvent) => {
    if (disposed || event.pointerId !== pointerId) return;

    if (moveListenerOptions?.passive === false) {
      event.preventDefault();
    }

    const client = { clientX: event.clientX, clientY: event.clientY };
    updateThreshold(client);
    onMove?.(client, { didExceedThreshold: thresholdExceeded });

    if (coalesceMoves && thresholdExceeded) {
      pendingClient = client;
      scheduleCoalesced();
    }
  };

  const handleUp = (event: PointerEvent) => {
    if (disposed || event.pointerId !== pointerId) return;

    // Do not re-evaluate threshold on up — only pointermove may set it
    // (matches prior marquee/drag semantics; release coords alone must not
    // flip a click into a drag).
    const client = { clientX: event.clientX, clientY: event.clientY };
    cleanup({ flushPending: coalesceMoves });
    onUp?.(client, { didExceedThreshold: thresholdExceeded });
  };

  const handleCancel = (event: PointerEvent) => {
    if (disposed || event.pointerId !== pointerId) return;

    cleanup({ flushPending: false });
    onCancel?.();
  };

  if (capturePointer) {
    captureTarget.setPointerCapture(pointerId);
  }
  const unbind = bindWindowPointerListeners(
    { move: handleMove, up: handleUp, cancel: handleCancel },
    { moveListenerOptions },
  );

  return {
    dispose: () => {
      cleanup({ flushPending: false });
    },
  };
}
