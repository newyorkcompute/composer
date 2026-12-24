// react-doctor-disable-next-line react-doctor/no-flush-sync -- the app has no View Transitions, and tools need the rendered change
import { flushSync } from "react-dom";
import type { StoreAction } from "@composer/song";

/**
 * Renders a tool's change before returning. Several tools can run back to back,
 * and each one reads the project as last rendered.
 */
export function dispatchAndRender(
  dispatch: (action: StoreAction) => void,
  action: StoreAction,
): void {
  flushSync(() => dispatch(action));
}
