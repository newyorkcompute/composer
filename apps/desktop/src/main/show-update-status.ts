import { dialog, type MessageBoxOptions } from "electron";

import { appMetadata } from "../app-metadata";
import type { AppUpdateStatus } from "../shared/app-update";
import type { AppUpdates } from "./app-updates";

const NAME = appMetadata.productName;

function describe(status: AppUpdateStatus, currentVersion: string): MessageBoxOptions {
  switch (status.kind) {
    case "none":
      return { message: `${NAME} is up to date`, detail: `You have version ${currentVersion}.` };
    case "downloading":
      return {
        message: `${NAME} ${status.version} is downloading`,
        detail: "An Update button appears at the top right when it’s ready.",
      };
    case "ready":
      return {
        message: `${NAME} ${status.version} is ready`,
        detail: `Restart ${NAME} to use it.`,
        buttons: ["Restart", "Later"],
      };
    case "manual":
      return {
        message: `${NAME} ${status.version} is out`,
        detail: "This copy couldn’t update itself. Download the new version and move it to your Applications folder.",
        buttons: ["Open Download Page", "Later"],
      };
  }
}

/** What Check for Updates… in the menu does. The menu is there without a window too, so this needs none. */
export async function showUpdateStatus(updates: AppUpdates, currentVersion: string): Promise<void> {
  let status: AppUpdateStatus;
  try {
    status = await updates.check();
  } catch (error) {
    console.error("Checking for updates failed:", error);
    await dialog.showMessageBox({
      type: "error",
      message: `${NAME} couldn’t check for updates`,
      detail: "Check your connection, then try again.",
    });
    return;
  }
  const options = describe(status, currentVersion);
  const { response } = await dialog.showMessageBox({ type: "info", cancelId: 1, ...options });
  if (!options.buttons || response !== 0) return;
  try {
    await updates.install();
  } catch (error) {
    console.error("Opening the download page failed:", error);
    await dialog.showMessageBox({
      type: "error",
      message: `${NAME} couldn’t open the download page`,
      detail: "Open github.com/newyorkcompute/composer/releases in your browser.",
    });
  }
}
