import { act } from "@testing-library/react";

/** Waits for the next animation frame, and for React to handle what it did. */
export function flushRaf(): Promise<void> {
  return act(async () => {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  });
}
