import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildEngine } from "@composer/engine/build";
import puppeteer from "puppeteer-core";

import desktopPackage from "../../package.json" with { type: "json" };
import { appMetadata } from "../../src/app-metadata.ts";

export const desktopRoot = path.resolve(import.meta.dirname, "../..");

export const packageDirectory = path.join(
  desktopRoot,
  "out",
  `${appMetadata.productName}-${process.platform}-${process.arch}`,
);

const START_TIMEOUT_MS = 30_000;
const CONTROL_TIMEOUT_MS = 10_000;

export function packagedExecutable() {
  const relativePath =
    process.platform === "darwin"
      ? `${appMetadata.productName}.app/Contents/MacOS/${appMetadata.productName}`
      : appMetadata.productName;
  const executable = path.join(packageDirectory, relativePath);
  if (!fs.existsSync(executable)) {
    throw new Error(`No packaged app at ${executable}. Run "npm run build" first.`);
  }
  return executable;
}

/** Only the Mac app comes with the native engine, but it can keep time and export on any system. */
export async function addNativeEngine(executable) {
  if (process.platform === "darwin") return;
  const resources = path.join(path.dirname(executable), "resources");
  fs.copyFileSync(await buildEngine(), path.join(resources, "composer-engine"));
}

/** The placeholder unlocks the chat box. Nothing here sends a request with it. */
function testEnvironment() {
  const env = { ...process.env, GEMINI_API_KEY: "placeholder" };
  // Keeps the native engine from needing a sound card, or making a sound.
  env.COMPOSER_ENGINE_OUTPUT = "clock";
  delete env.ELEVENLABS_API_KEY;
  delete env.ACE_MUSIC_API_KEY;
  delete env.MUREKA_API_KEY;
  delete env.OPENAI_API_KEY;
  delete env.ANTHROPIC_API_KEY;
  delete env.COMPOSER_DESKTOP_SMOKE;
  return env;
}

/** Chromium writes the port it picked, so parallel runs never collide. */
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
  // The group holds xvfb-run, Xvfb and every Electron process. On macOS a polite stop would
  // ask about unsaved changes and wait for an answer.
  process.kill(-child.pid, process.platform === "darwin" ? "SIGKILL" : "SIGTERM");
  return exited;
}

/**
 * Runs `use` with the app's window, on a fresh profile, then stops the app.
 * `seedProfile` can write settings into the profile before the app reads them.
 * The welcome screen would cover the window, so it only shows with `isFirstLaunch`, and the card
 * about a new version only with `isAfterUpdate`.
 */
export async function withComposer(
  use,
  { executable = packagedExecutable(), extraArgs = [], extraEnv, seedProfile, isFirstLaunch = false, isAfterUpdate = false } = {},
) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "composer-profile-"));
  if (!isFirstLaunch) fs.writeFileSync(path.join(userDataDir, "welcome.json"), "{}");
  if (!isAfterUpdate) {
    fs.writeFileSync(path.join(userDataDir, "last-version.json"), JSON.stringify({ version: desktopPackage.version }));
  }
  seedProfile?.(userDataDir);
  const args = [...extraArgs, "--remote-debugging-port=0", `--user-data-dir=${userDataDir}`];
  // Linux CI images block the sandbox helper, and macOS would ask for the keychain.
  args.push(process.platform === "darwin" ? "--use-mock-keychain" : "--no-sandbox");
  const needsDisplay = process.platform === "linux" && !process.env.DISPLAY;
  const command = needsDisplay ? "xvfb-run" : executable;
  const child = spawn(command, needsDisplay ? ["-a", executable, ...args] : args, {
    detached: true,
    env: { ...testEnvironment(), ...extraEnv },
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
    // The last part of the window to appear, once the song is loaded.
    // Found by its attribute, because a dialog over it hides its role.
    await page.waitForSelector('[aria-label="Arrangement"]');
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
