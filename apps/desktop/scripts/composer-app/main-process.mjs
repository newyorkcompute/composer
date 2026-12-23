import { once } from "node:events";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { flipFuses, FuseV1Options, FuseVersion } from "@electron/fuses";

import { packageDirectory, packagedExecutable } from "./app.mjs";

/**
 * Copies the packaged app and lets the copy's main process be inspected, which the
 * shipped app forbids. Native dialogs can then be answered with no test code in the app.
 */
export async function copyInspectableApp() {
  const original = packagedExecutable();
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "composer-inspectable-"));
  fs.cpSync(packageDirectory, directory, { recursive: true, verbatimSymlinks: true });
  const executable = path.join(directory, path.relative(packageDirectory, original));
  await flipFuses(executable, {
    version: FuseVersion.V1,
    resetAdHocDarwinSignature: process.platform === "darwin",
    [FuseV1Options.EnableNodeCliInspectArguments]: true,
  });
  return { executable, remove: () => fs.rmSync(directory, { recursive: true, force: true }) };
}

export async function findFreePort() {
  const server = net.createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  server.close();
  await once(server, "close");
  return port;
}

/** Runs code in the main process, where `require` is available, and returns its value. */
async function evaluateInMain(port, expression) {
  const [target] = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await once(socket, "open");
  try {
    socket.send(
      JSON.stringify({
        id: 1,
        method: "Runtime.evaluate",
        params: { expression, includeCommandLineAPI: true, returnByValue: true },
      }),
    );
    const [{ data }] = await once(socket, "message");
    const { error, result } = JSON.parse(data);
    const failure = error?.message ?? result.exceptionDetails?.exception?.description;
    if (failure) throw new Error(`Main process: ${failure}`);
    return result.result.value;
  } finally {
    socket.close();
  }
}

/** The parts of the app that belong to the operating system: its menus and file dialogs. */
export function nativeControls(port) {
  return {
    /** Every later dialog to save or open a file picks this path. */
    answerFileDialogs: (filePath) =>
      evaluateInMain(
        port,
        `{
          const { dialog } = require("electron");
          const answer = ${JSON.stringify(filePath)};
          dialog.showSaveDialog = async () => ({ canceled: false, filePath: answer });
          dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [answer] });
        }`,
      ),
    chooseMenuItem: (menu, item) =>
      evaluateInMain(
        port,
        `require("electron").Menu.getApplicationMenu()
          .items.find(({ label }) => label === ${JSON.stringify(menu)})
          .submenu.items.find(({ label }) => label === ${JSON.stringify(item)})
          .click()`,
      ),
  };
}
