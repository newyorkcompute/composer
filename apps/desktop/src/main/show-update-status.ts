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
    case "restarting":
      return {
        message: `${NAME} is restarting`,
        detail: `It opens again as version ${status.version} in a few seconds.`,
      };
    case "ready":
      return {
        message: `${NAME} ${status.version} is ready`,
        detail: `Restart ${NAME} to use it.`,
        buttons: ["Restart", "Later"],
      };
    case "misplaced":
      return {
        message: `Move ${NAME} so it can update?`,
        detail: `macOS doesn’t let a downloaded app change until it has been moved. ${NAME} moves to your Applications folder and opens again, then downloads version ${status.version}.`,
        buttons: ["Move and Reopen", "Later"],
      };
    case "manual":
      return {
        message: `${NAME} ${status.version} is out`,
        detail: "This copy couldn’t update itself. Download the new version, then drag it to your Applications folder.",
        buttons: ["Download", "Later"],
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
  await offer(updates, status, currentVersion);
}

/** What the Update button does. Anything but a restart needs an explanation first. */
export async function installUpdate(updates: AppUpdates, currentVersion: string): Promise<void> {
  const status = updates.getStatus();
  if (status.kind === "ready") await updates.install();
  else await offer(updates, status, currentVersion);
}

async function offer(updates: AppUpdates, status: AppUpdateStatus, currentVersion: string): Promise<void> {
  const options = describe(status, currentVersion);
  const { response } = await dialog.showMessageBox({ type: "info", cancelId: 1, ...options });
  if (!options.buttons || response !== 0) return;
  try {
    await updates.install();
  } catch (error) {
    console.error("Starting the download failed:", error);
    await dialog.showMessageBox({
      type: "error",
      message: `${NAME} couldn’t start the download`,
      detail: "Open github.com/newyorkcompute/composer/releases in your browser.",
    });
  }
}
