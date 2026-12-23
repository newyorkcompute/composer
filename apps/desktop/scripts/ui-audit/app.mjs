import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import puppeteer from "puppeteer-core";

import { LOOP_FILE } from "./fixtures.mjs";

export const desktopRoot = path.resolve(import.meta.dirname, "../..");

const START_TIMEOUT_MS = 30_000;
const CONTROL_TIMEOUT_MS = 10_000;

function packagedExecutable() {
  const outDirectory = path.join(desktopRoot, "out");
  const packageName = `Composer-${process.platform}-${process.arch}`;
  const relativePath =
    process.platform === "darwin" ? "Composer.app/Contents/MacOS/Composer" : "Composer";
  const executable = path.join(outDirectory, packageName, relativePath);
  if (!fs.existsSync(executable)) {
    throw new Error(`No packaged app at ${executable}. Run "npm run build" first.`);
  }
  return executable;
}

/** The placeholder unlocks the chat box. No scene sends a request with it. */
function auditEnvironment() {
  const env = { ...process.env, GEMINI_API_KEY: "ui-audit-placeholder" };
  delete env.ELEVENLABS_API_KEY;
  delete env.OPENAI_API_KEY;
  delete env.COMPOSER_DESKTOP_SMOKE;
  return env;
}

/** A sample folder on the profile, so the browser has rows to audit. */
function seedSampleLibrary(userDataDir) {
  const samples = path.join(userDataDir, "Samples");
  fs.mkdirSync(path.join(samples, "Drums"), { recursive: true });
  fs.writeFileSync(path.join(samples, "Drums", "Kick Loop.wav"), LOOP_FILE.bytes);
  fs.writeFileSync(
    path.join(userDataDir, "sample-library.json"),
    JSON.stringify({
      roots: [{ path: samples, name: "Samples", addedAt: new Date().toISOString() }],
    }),
  );
}

/** Chromium writes the port it picked, so parallel audits never collide. */
async function readDebugPort(userDataDir, child) {
  const portFile = path.join(userDataDir, "DevToolsActivePort");
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Composer exited with code ${child.exitCode} before it was ready.`);
    }
    if (fs.existsSync(portFile)) {
      const port = fs.readFileSync(portFile, "utf8").split("\n")[0];
      if (port) return port;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Composer did not open its debug port.");
}

function stop(child) {
  if (child.exitCode !== null) return Promise.resolve();
  const exited = new Promise((resolve) => child.once("exit", resolve));
  // The group holds xvfb-run, Xvfb and every Electron process.
  process.kill(-child.pid, "SIGTERM");
  return exited;
}

/** Runs `use` with the packaged app's window, on an empty profile, then stops the app. */
export async function withComposer(use) {
  const executable = packagedExecutable();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "composer-ui-audit-"));
  seedSampleLibrary(userDataDir);
  const args = ["--remote-debugging-port=0", `--user-data-dir=${userDataDir}`];
  // Linux CI images block the sandbox helper, and macOS would ask for the keychain.
  args.push(process.platform === "darwin" ? "--use-mock-keychain" : "--no-sandbox");
  const needsDisplay = process.platform === "linux" && !process.env.DISPLAY;
  const command = needsDisplay ? "xvfb-run" : executable;
  const child = spawn(command, needsDisplay ? ["-a", executable, ...args] : args, {
    detached: true,
    env: auditEnvironment(),
    stdio: "ignore",
  });
  await new Promise((resolve, reject) => {
    child.once("spawn", resolve);
    child.once("error", reject);
  });

  let browser;
  try {
    const port = await readDebugPort(userDataDir, child);
    browser = await puppeteer.connect({
      browserURL: `http://127.0.0.1:${port}`,
      defaultViewport: null,
    });
    const target = await browser.waitForTarget((candidate) =>
      candidate.url().endsWith("/index.html"),
    );
    const page = await target.page();
    page.setDefaultTimeout(CONTROL_TIMEOUT_MS);
    await page.waitForSelector('::-p-aria([name="Transport controls"][role="toolbar"])');
    return await use(page);
  } finally {
    await browser?.disconnect();
    await stop(child);
    // Electron can outlive xvfb-run for a moment and still write to its profile.
    await fs.promises.rm(userDataDir, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 200,
    });
  }
}
