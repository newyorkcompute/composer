export type PendingPointerClient = {
  clientX: number;
  clientY: number;
};

/** Resolve the client coordinates used to flush a throttled drag preview on pointer-up. */
export function resolveClipDragFlushClient(
  finalClientX: number | undefined,
  finalClientY: number | undefined,
  pending: PendingPointerClient | null,
  lastClientX: number,
  startClientY: number,
): PendingPointerClient {
  return {
    clientX: finalClientX ?? pending?.clientX ?? lastClientX,
    clientY: finalClientY ?? pending?.clientY ?? startClientY,
  };
}
