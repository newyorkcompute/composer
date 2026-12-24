import type { WebContents } from "electron";

import { INTERFACE_SIZES, type InterfaceSize } from "../shared/interface-size";

/**
 * The interface size is the page's zoom, which Chromium saves and restores
 * itself. Older versions could leave a zoom between two sizes, so this gives
 * the nearest one.
 */
export function getInterfaceSize(webContents: WebContents): InterfaceSize {
  const percent = webContents.getZoomFactor() * 100;
  return INTERFACE_SIZES.reduce((nearest, size) =>
    Math.abs(size - percent) < Math.abs(nearest - percent) ? size : nearest,
  );
}

export function setInterfaceSize(webContents: WebContents, size: InterfaceSize): void {
  webContents.setZoomFactor(size / 100);
}

/** Moves to the next larger or smaller size, and stays put at either end. */
export function stepInterfaceSize(webContents: WebContents, step: 1 | -1): void {
  const index = INTERFACE_SIZES.indexOf(getInterfaceSize(webContents));
  const next = INTERFACE_SIZES[index + step];
  if (next) setInterfaceSize(webContents, next);
}
