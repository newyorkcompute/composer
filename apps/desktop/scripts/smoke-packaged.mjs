/* global clearTimeout, console, process, setTimeout */

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const desktopRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const outDirectory = path.join(desktopRoot, "out");
// "Composer" for a release and "Composer Dev" for any other build. The newest one is the one to test.
const [application] = fs
  .globSync("Composer*-darwin-*/Composer*.app", { cwd: outDirectory })
  .map((name) => path.join(outDirectory, name))
  .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);

if (!application) {
  throw new Error("Packaged Composer application was not found.");
}

const executable = path.join(application, "Contents", "MacOS", path.basename(application, ".app"));

const child = spawn(executable, [], {
  env: { ...process.env, COMPOSER_DESKTOP_SMOKE: "1" },
  stdio: ["ignore", "pipe", "pipe"],
});

let output = "";
child.stdout.on("data", (chunk) => {
  output += chunk.toString();
});
child.stderr.on("data", (chunk) => {
  output += chunk.toString();
});

const timeout = setTimeout(() => {
  child.kill("SIGTERM");
}, 20_000);

const exitCode = await new Promise((resolve) => {
  child.once("exit", resolve);
});
clearTimeout(timeout);

if (exitCode !== 0 || !output.includes("COMPOSER_DESKTOP_SMOKE_OK")) {
  console.error(output);
  throw new Error(`Packaged Composer smoke test failed (exit ${exitCode}).`);
}

console.log("Packaged Composer smoke test passed.");
