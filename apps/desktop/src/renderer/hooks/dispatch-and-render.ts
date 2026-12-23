import { flushSync } from "react-dom";
import type { StoreAction } from "@/lib/project";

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
