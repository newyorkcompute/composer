#!/usr/bin/env node
/**
 * Drive a disposable Composer Electron instance over the Chrome DevTools Protocol.
 * stdout is one JSON object. Logs from the app go to the run's forge.log.
 */

import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Cdp } from "./cdp.mjs";
import { INSPECT_HELPERS } from "./inspect-helpers.mjs";

const skillDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(skillDir, "../../..");
const desktopRoot = path.join(repoRoot, "apps/desktop");
const forgeBin = path.join(repoRoot, "node_modules/.bin/electron-forge");
const controlsModule = path.join(desktopRoot, "scripts/composer-app/controls.mjs");
const DEFAULT_PORT = 9333;
const READY_TIMEOUT_MS = 180_000;

const HELP = `control-composer — drive Composer over CDP

Usage:
  node .agents/skills/verify-composer/control-composer.mjs <command> [options]

Commands:
  launch              Start an isolated Electron dev instance
  doctor              Read-only check that the instance is ours and usable
  info                Print the run record (port, pid, evidence dir)
  snapshot [--path]   List interactive controls as role + accessible name
  screenshot --path   Capture the Composer window as PNG
  click --role --name Click one control with a real mouse event
  fill --role --name --value
                      Replace a field's text and commit with Enter
  drop --path <file> [--at start|middle]
                      Drop a file below the last track, like a drag from the file manager
  drag --role --name (--to-role --to-name | --by <x,y>)
                      Drag one control with the mouse onto another, or by an offset in pixels
  press <key>         Dispatch a key, e.g. Space, Enter, Escape, Meta+Comma
  wait-settle         Wait for two frames plus a short idle
  cleanup             Stop the instance this run started. Keeps evidence/

Options:
  --dry-run           Print the action for launch and cleanup without doing it
  --role <role>       ARIA role (button, spinbutton, menuitem, menuitemradio, group, slider)
  --name <name>       Accessible name, or the control's first text line
  --value <text>      Value for fill
  --path <file>       Artifact path, or the file to drop. Relative paths resolve from the
                      current directory
  --at <place>        Where drop puts the file: start of the song, or middle (default)
  --to-role, --to-name
                      The control that drag ends on
  --by <x,y>          How far drag goes, in pixels, such as 192,0

Environment:
  COMPOSER_VERIFY_ROOT   Run directory. Default: <os tmp>/composer-verify
  COMPOSER_VERIFY_PORT   Debug port for launch. Default: ${DEFAULT_PORT}

A second launch against a live default instance is refused. Parallel runs need
their own COMPOSER_VERIFY_ROOT and COMPOSER_VERIFY_PORT.
`;

function paths() {
  const root =
    process.env.COMPOSER_VERIFY_ROOT || path.join(os.tmpdir(), "composer-verify");
  return {
    root,
    statePath: path.join(root, "run.json"),
    userDataDir: path.join(root, "user-data"),
    evidenceDir: path.join(root, "evidence"),
    logPath: path.join(root, "forge.log"),
  };
}

function emit(payload, code = 0) {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
  process.exit(code);
}

function fail(error, next, extra = {}) {
  emit({ ok: false, error, next, ...extra }, 1);
}

function readState() {
  const { statePath } = paths();
  if (!fs.existsSync(statePath)) return null;
  return JSON.parse(fs.readFileSync(statePath, "utf8"));
}

function writeState(state) {
  const { root, statePath } = paths();
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`);
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function processStat(pid) {
  try {
    return execFileSync("ps", ["-o", "stat=", "-p", String(pid)], {
      encoding: "utf8",
    }).trim();
  } catch {
    return "";
  }
}

/** A pid that still owns the debug port. Zombies pass kill(pid, 0) until reaped. */
function pidBlocking(pid) {
  if (!pidAlive(pid)) return false;
  return !processStat(pid).startsWith("Z");
}

async function waitUntilUnblocked(pids, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (pids.some((pid) => pidBlocking(pid)) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

function dataDirNeedles(userDataDir) {
  const needles = new Set([userDataDir]);
  try {
    needles.add(fs.realpathSync(userDataDir));
  } catch {
    // The directory may already be gone during cleanup.
  }
  return [...needles];
}

function pidsForDataDir(userDataDir) {
  const needles = dataDirNeedles(userDataDir).map((dir) => `--user-data-dir=${dir}`);
  let listing = "";
  try {
    listing = execFileSync("ps", ["-ax", "-o", "pid=,command="], { encoding: "utf8" });
  } catch {
    return [];
  }
  const pids = [];
  for (const line of listing.split("\n")) {
    const match = line.trim().match(/^(\d+)\s+(.*)$/);
    if (!match) continue;
    const command = match[2];
    if (!needles.some((needle) => command.includes(needle))) continue;
    pids.push(Number(match[1]));
  }
  return pids;
}

function recordedPids(state) {
  if (!state) return [];
  const electronPids = Array.isArray(state.electronPids) ? state.electronPids : [];
  return [state.pid, ...electronPids].filter((pid) => Number.isInteger(pid) && pid > 0);
}

function instanceAlive(state) {
  if (!state) return false;
  if (pidAlive(state.pid)) return true;
  const recorded = Array.isArray(state.electronPids) ? state.electronPids : [];
  if (recorded.some((pid) => pidAlive(pid))) return true;
  return pidsForDataDir(state.userDataDir).some((pid) => pidAlive(pid));
}

function signalPid(pid, signal) {
  try {
    process.kill(-pid, signal);
    return;
  } catch {
    // The pid may not be a process-group leader.
  }
  try {
    process.kill(pid, signal);
  } catch {
    // Already exited.
  }
}

function parseArgs(argv) {
  const positional = [];
  const flags = { dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--dry-run") {
      flags.dryRun = true;
      continue;
    }
    if (token === "--help" || token === "-h") {
      flags.help = true;
      continue;
    }
    const withValue = ["--role", "--name", "--value", "--path", "--at", "--to-role", "--to-name", "--by"];
    if (withValue.includes(token)) {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) {
        fail(`${token} needs a value`, "Re-run with the flag and a value. See --help.");
      }
      flags[token.slice(2)] = value;
      i += 1;
      continue;
    }
    if (token.startsWith("--")) {
      fail(`Unknown option ${token}`, "See --help for the supported options.");
    }
    positional.push(token);
  }
  return { command: positional[0] || "", rest: positional.slice(1), flags };
}

function requireFlag(flags, name) {
  if (!flags[name]) {
    fail(`Missing --${name}`, `Re-run the command with --${name}. See --help.`);
  }
  return flags[name];
}

async function portResponds(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json/version`, {
      signal: AbortSignal.timeout(500),
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function listTargets(port) {
  const response = await fetch(`http://127.0.0.1:${port}/json/list`, {
    signal: AbortSignal.timeout(2000),
  });
  if (!response.ok) {
    throw new Error(`CDP target list returned ${response.status}`);
  }
  return response.json();
}

function candidatePages(targets) {
  return targets.filter(
    (target) =>
      target.type === "page" &&
      typeof target.webSocketDebuggerUrl === "string" &&
      !String(target.url).startsWith("devtools://"),
  );
}

const DROP_TYPES = {
  ".wav": "audio/wav",
  ".aif": "audio/aiff",
  ".aiff": "audio/aiff",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".flac": "audio/flac",
  ".ogg": "audio/ogg",
  ".mid": "audio/midi",
  ".midi": "audio/midi",
};

async function connectApp(state) {
  let targets;
  try {
    targets = await listTargets(state.port);
  } catch (error) {
    fail(
      `CDP is not answering on port ${state.port}: ${error.message}`,
      "Run doctor. If it fails, run cleanup and launch again.",
    );
  }
  const pages = candidatePages(targets);
  let lastError = "No Composer page was found.";
  for (const page of pages) {
    const cdp = new Cdp(page.webSocketDebuggerUrl);
    try {
      await cdp.open();
      const ready = await cdp.evaluate(
        `Boolean(document.querySelector('[aria-label="Transport controls"]'))`,
      );
      if (ready) return { cdp, page };
      cdp.close();
    } catch (error) {
      lastError = error.message;
      cdp.close();
    }
  }
  fail(lastError, "Wait and run doctor. DevTools pages are ignored; the window must show Transport controls.", {
    pages: pages.map((page) => ({ title: page.title, url: page.url })),
  });
}

async function withApp(fn) {
  const state = readState();
  if (!state) {
    fail("No verification instance is recorded.", "Run launch before driving the app.");
  }
  if (!instanceAlive(state)) {
    fail(
      `Recorded process ${state.pid} is not running.`,
      "Run cleanup, then launch, before driving the app.",
    );
  }
  const session = await connectApp(state);
  try {
    return await fn(session.cdp, state, session.page);
  } finally {
    session.cdp.close();
  }
}

function controlSummary(item) {
  return {
    role: item.role,
    name: item.name,
    pressed: item.pressed,
    disabled: item.disabled,
  };
}

async function snapshotControls(cdp) {
  const controls = await cdp.evaluate(`(() => {
    ${INSPECT_HELPERS}
    return verifyControls().map((item) => ({
      role: item.role,
      name: item.name,
      firstLine: item.firstLine,
      pressed: item.pressed,
      disabled: item.disabled,
    }));
  })()`);
  return Array.isArray(controls) ? controls : [];
}

function formatSnapshot(controls) {
  const lines = controls.slice(0, 400).map((item) => {
    const pressed = item.pressed == null ? "" : ` pressed=${item.pressed}`;
    const disabled = item.disabled ? " disabled" : "";
    return `${item.role} "${item.name}"${pressed}${disabled}`;
  });
  if (controls.length > 400) {
    lines.push(`… ${controls.length - 400} more controls truncated`);
  }
  return lines.join("\n");
}

async function locate(cdp, role, name) {
  const found = await cdp.evaluate(`(() => {
    ${INSPECT_HELPERS}
    const matches = verifyMatches(${JSON.stringify(role)}, ${JSON.stringify(name)});
    if (matches.length !== 1) {
      return {
        ok: false,
        count: matches.length,
        matches: matches.slice(0, 8).map((item) => ({
          role: item.role,
          name: item.name,
          pressed: item.pressed,
        })),
      };
    }
    const item = matches[0];
    item.el.scrollIntoView({ block: "center", inline: "center" });
    const rect = item.el.getBoundingClientRect();
    document.querySelectorAll("[data-composer-verify-target]").forEach((node) => {
      node.removeAttribute("data-composer-verify-target");
    });
    item.el.setAttribute("data-composer-verify-target", "1");
    return {
      ok: true,
      role: item.role,
      name: item.name,
      pressed: item.pressed,
      disabled: item.disabled,
      x: rect.x + rect.width / 2,
      y: rect.y + rect.height / 2,
      width: rect.width,
      height: rect.height,
    };
  })()`);
  if (!found?.ok) {
    fail(
      found?.count
        ? `Found ${found.count} controls for role ${role} name ${JSON.stringify(name)}.`
        : `No control for role ${role} name ${JSON.stringify(name)}.`,
      "Run snapshot and choose a role and name from that list.",
      { matches: found?.matches || [] },
    );
  }
  if (found.width < 1 || found.height < 1) {
    fail(
      `${role} ${JSON.stringify(name)} has no visible box.`,
      "Open the surface that shows the control, then click again.",
      { control: controlSummary(found) },
    );
  }
  return found;
}

const KEYS = {
  Space: { key: " ", code: "Space", windowsVirtualKeyCode: 32 },
  Enter: { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 },
  Escape: { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 },
  Tab: { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 },
  F10: { key: "F10", code: "F10", windowsVirtualKeyCode: 121 },
  ArrowRight: { key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 },
  ArrowRight: { key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 },
  Comma: { key: ",", code: "Comma", windowsVirtualKeyCode: 188 },
  ",": { key: ",", code: "Comma", windowsVirtualKeyCode: 188 },
};

function keySpec(token) {
  if (KEYS[token]) return KEYS[token];
  if (/^[a-zA-Z]$/.test(token)) {
    const letter = token.toLowerCase();
    return {
      key: letter,
      code: `Key${letter.toUpperCase()}`,
      windowsVirtualKeyCode: letter.toUpperCase().charCodeAt(0),
    };
  }
  fail(
    `Unsupported key ${JSON.stringify(token)}.`,
    "Use Space, Enter, Escape, Tab, F10, ArrowRight, a single letter, or a modifier plus one of those (Meta+Comma, Shift+F10).",
  );
}

async function dispatchKey(cdp, chord) {
  const parts = chord.split("+").filter(Boolean);
  if (parts.length === 0) {
    fail("press needs a key.", "Example: press Space");
  }
  let modifiers = 0;
  const keys = [];
  for (const part of parts) {
    if (part === "Meta" || part === "Cmd" || part === "Command") modifiers |= 4;
    else if (part === "Ctrl" || part === "Control") modifiers |= 2;
    else if (part === "Alt" || part === "Option") modifiers |= 1;
    else if (part === "Shift") modifiers |= 8;
    else keys.push(part);
  }
  if (keys.length !== 1) {
    fail(
      `Could not parse key chord ${JSON.stringify(chord)}.`,
      "Use one key, optionally with Meta, Ctrl, Alt, or Shift. Example: Meta+Comma.",
    );
  }
  const spec = keySpec(keys[0]);
  const event = { ...spec, modifiers };
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", ...event });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
}

/** Starts a virtual display where there is none, as in a cloud container. */
async function startDisplay(logFd) {
  if (process.platform !== "linux" || process.env.DISPLAY || process.env.WAYLAND_DISPLAY) return null;
  const child = spawn("Xvfb", ["-displayfd", "3", "-screen", "0", "1600x1000x24", "-nolisten", "tcp"], {
    detached: true,
    stdio: ["ignore", logFd, logFd, "pipe"],
  });
  const number = await new Promise((resolve) => {
    child.once("error", () => resolve(""));
    child.once("exit", () => resolve(""));
    // Xvfb writes the number and the line end apart, and quits if the pipe closes between them.
    let written = "";
    child.stdio[3].on("data", (data) => {
      written += data;
      if (written.endsWith("\n")) resolve(written.trim());
    });
  });
  if (!number) {
    fail("There is no display, and Xvfb did not start.", "Install Xvfb, or set DISPLAY, then launch again.");
  }
  child.stdio[3].destroy();
  child.unref();
  return { pid: child.pid, name: `:${number}` };
}

async function commandLaunch(flags) {
  const { root, userDataDir, evidenceDir, logPath } = paths();
  const port = Number(process.env.COMPOSER_VERIFY_PORT || DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    fail("COMPOSER_VERIFY_PORT must be a TCP port.", "Set COMPOSER_VERIFY_PORT to an integer from 1 to 65535.");
  }
  const existing = readState();
  if (existing && instanceAlive(existing)) {
    fail(
      `A verification instance is already running as pid ${existing.pid} on port ${existing.port}.`,
      "Run cleanup first, or set COMPOSER_VERIFY_ROOT and COMPOSER_VERIFY_PORT for a second instance.",
    );
  }
  const args = [
    "start",
    "--",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    // macOS would ask about the keychain otherwise. Saved keys last until the app ends.
    "--use-mock-keychain",
  ];
  if (flags.dryRun) {
    emit({
      ok: true,
      dryRun: true,
      command: "launch",
      cwd: desktopRoot,
      argv: [process.execPath, forgeBin, ...args],
      userDataDir,
      evidenceDir,
      port,
    });
  }
  const nodeVersion = process.versions.node.split(".").map(Number);
  if (nodeVersion[0] < 22 || (nodeVersion[0] === 22 && nodeVersion[1] < 13)) {
    fail(
      `Node.js ${process.versions.node} is too old for Electron Forge.`,
      "Re-run launch with Node.js >= 22.13, which this repo requires.",
    );
  }
  if (!fs.existsSync(forgeBin)) {
    fail(
      `electron-forge is not installed at ${forgeBin}.`,
      "From the repo root, run npm install, then launch again.",
    );
  }
  if (await portResponds(port)) {
    fail(
      `Port ${port} is already serving a debugger.`,
      "Choose another COMPOSER_VERIFY_PORT, or stop the process that owns this port without killing Composer by name.",
    );
  }
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(userDataDir, { recursive: true });
  // The welcome screen would cover the window. Help > Welcome to Composer still opens it.
  fs.writeFileSync(path.join(userDataDir, "welcome.json"), "{}");
  // So would the card about what is new, which shows when this names another version.
  const { version } = JSON.parse(fs.readFileSync(path.join(desktopRoot, "package.json"), "utf8"));
  fs.writeFileSync(path.join(userDataDir, "last-version.json"), JSON.stringify({ version }));
  fs.mkdirSync(evidenceDir, { recursive: true });
  const logFd = fs.openSync(logPath, "a");
  const env = { ...process.env };
  delete env.COMPOSER_DESKTOP_SMOKE;
  // Development uses the live accounts otherwise.
  env.COMPOSER_SERVER_URL ||= "off";
  const display = await startDisplay(logFd);
  if (display) env.DISPLAY = display.name;
  // Electron refuses to run as root with its sandbox on.
  if (process.getuid?.() === 0) env.ELECTRON_DISABLE_SANDBOX = "1";
  env.PATH = `${path.dirname(process.execPath)}${path.delimiter}${env.PATH ?? ""}`;
  const child = spawn(process.execPath, [forgeBin, ...args], {
    cwd: desktopRoot,
    detached: true,
    stdio: ["ignore", logFd, logFd],
    env,
  });
  child.unref();
  fs.closeSync(logFd);
  const state = {
    pid: child.pid,
    displayPid: display?.pid,
    port,
    userDataDir,
    evidenceDir,
    logPath,
    cwd: desktopRoot,
    startedAt: new Date().toISOString(),
  };
  writeState(state);

  const deadline = Date.now() + READY_TIMEOUT_MS;
  let lastError = "Transport controls did not appear.";
  let lastReloadAt = 0;
  while (Date.now() < deadline) {
    if (!pidAlive(child.pid) && pidsForDataDir(userDataDir).length === 0) {
      lastError = `electron-forge exited before Composer was ready. See ${logPath}`;
      break;
    }
    try {
      const targets = await listTargets(port);
      const pages = candidatePages(targets);
      if (pages.length === 0) lastError = "Debug port is up, but the Composer window is not listed yet.";
      for (const page of pages) {
        const cdp = new Cdp(page.webSocketDebuggerUrl);
        try {
          await cdp.open();
          const ready = await cdp.evaluate(
            `Boolean(document.querySelector('[aria-label="Transport controls"]'))`,
          );
          if (ready) {
            cdp.close();
            const electronPids = pidsForDataDir(userDataDir);
            const readyState = { ...state, electronPids, title: page.title, url: page.url };
            writeState(readyState);
            emit({ ok: true, command: "launch", ...readyState });
          }
          const shell = await cdp.evaluate(
            `({empty: Boolean(document.getElementById("root")) && document.getElementById("root").childElementCount === 0})`,
          );
          if (shell?.empty && Date.now() - lastReloadAt > 3000) {
            lastReloadAt = Date.now();
            await cdp.send("Page.reload", { ignoreCache: false });
            lastError = "Composer loaded a blank renderer. Reloaded the window and kept waiting for Transport controls.";
          } else if (shell?.empty) {
            lastError = "Composer loaded a blank renderer. Waiting for the reload to render Transport controls.";
          } else {
            lastError = `Page ${page.title} is open, but Transport controls are not in the document yet.`;
          }
          cdp.close();
        } catch (error) {
          lastError = error.message;
          cdp.close();
        }
      }
    } catch (error) {
      lastError = error.message;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const cleaned = await commandCleanup({ dryRun: false, quiet: true });
  const next =
    cleaned?.ok === false
      ? `${cleaned.error} ${cleaned.next}`
      : `Launch was cleaned up. Read ${logPath}, then launch again.`;
  fail(lastError, next);
}

async function commandDoctor() {
  const state = readState();
  if (!state) {
    fail("No verification instance is recorded.", "Run launch, then doctor.");
  }
  const processUp = instanceAlive(state);
  let browser = null;
  let page = null;
  let transport = false;
  if (processUp) {
    try {
      const version = await fetch(`http://127.0.0.1:${state.port}/json/version`, {
        signal: AbortSignal.timeout(2000),
      });
      if (version.ok) browser = await version.json();
      const session = await connectApp(state);
      page = { title: session.page.title, url: session.page.url };
      transport = true;
      session.cdp.close();
    } catch (error) {
      if (error && typeof error === "object" && "code" in error) throw error;
      fail(
        error instanceof Error ? error.message : "Doctor could not reach the page.",
        "Run cleanup and launch again if this instance should be usable.",
      );
    }
  }
  const ok = Boolean(processUp && transport && browser);
  const payload = {
    ok,
    command: "doctor",
    pid: state.pid,
    processUp,
    port: state.port,
    browser: browser?.Browser || null,
    page,
    transport,
    userDataDir: state.userDataDir,
    evidenceDir: state.evidenceDir,
    logPath: state.logPath,
  };
  if (!ok) {
    emit(
      {
        ...payload,
        error: processUp
          ? "Process is up but Transport controls are not ready."
          : "Recorded process is not running.",
        next: "Run cleanup, then launch, then doctor.",
      },
      1,
    );
  }
  emit(payload);
}

async function commandCleanup(flags) {
  const state = readState();
  const { statePath, userDataDir } = paths();
  const scanned = state ? pidsForDataDir(state.userDataDir) : pidsForDataDir(userDataDir);
  const pids = [...new Set([...recordedPids(state), ...scanned, state?.displayPid])].filter(
    (pid) => pid && pidAlive(pid),
  );
  const actions = [];
  for (const pid of pids) actions.push(`signal SIGTERM to ${pid}`);
  if (fs.existsSync(userDataDir)) actions.push(`remove ${userDataDir}`);
  if (fs.existsSync(statePath)) actions.push(`remove ${statePath}`);
  if (flags.dryRun) {
    emit({
      ok: true,
      dryRun: true,
      command: "cleanup",
      actions,
      evidenceDir: state?.evidenceDir || paths().evidenceDir,
      kept: "evidence",
    });
  }
  if (pids.length > 0) {
    for (const pid of pids) signalPid(pid, "SIGTERM");
    await waitUntilUnblocked(pids, 5000);
    for (const pid of pids) {
      if (pidBlocking(pid)) signalPid(pid, "SIGKILL");
    }
    await waitUntilUnblocked(pids, 1000);
  }
  const stillAlive = pids.filter((pid) => pidBlocking(pid));
  if (stillAlive.length > 0) {
    const payload = {
      ok: false,
      command: "cleanup",
      error: `Could not stop pid ${stillAlive.join(", ")}.`,
      next: "Stop those processes, then run cleanup again. run.json was left in place.",
      stillAlive,
    };
    if (flags.quiet) return payload;
    emit(payload, 1);
  }
  fs.rmSync(userDataDir, { recursive: true, force: true });
  fs.rmSync(statePath, { force: true });
  const payload = {
    ok: true,
    command: "cleanup",
    evidenceDir: state?.evidenceDir || paths().evidenceDir,
    kept: "evidence",
  };
  if (flags.quiet) return payload;
  emit(payload);
}

async function commandSnapshot(flags) {
  await withApp(async (cdp, state) => {
    const controls = await snapshotControls(cdp);
    const text = formatSnapshot(controls);
    let pathWritten = null;
    if (flags.path) {
      pathWritten = path.resolve(flags.path);
      fs.mkdirSync(path.dirname(pathWritten), { recursive: true });
      fs.writeFileSync(pathWritten, `${text}\n`);
    }
    emit({
      ok: true,
      command: "snapshot",
      count: controls.length,
      path: pathWritten,
      evidenceDir: state.evidenceDir,
      text,
    });
  });
}

async function writeScreenshot(cdp, filePath) {
  const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
  const bytes = Buffer.from(shot.data, "base64");
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, bytes);
  return bytes.length;
}

async function commandScreenshot(flags) {
  const filePath = path.resolve(requireFlag(flags, "path"));
  await withApp(async (cdp, state) => {
    const bytes = await writeScreenshot(cdp, filePath);
    emit({
      ok: true,
      command: "screenshot",
      path: filePath,
      bytes,
      evidenceDir: state.evidenceDir,
    });
  });
}

async function commandClick(flags) {
  const role = requireFlag(flags, "role");
  const name = requireFlag(flags, "name");
  await withApp(async (cdp) => {
    const before = await locate(cdp, role, name);
    await cdp.evaluate(`(() => {
      const el = document.querySelector('[data-composer-verify-target="1"]');
      if (!el) return false;
      el.focus();
      el.click();
      return true;
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    if (flags.path) {
      await writeScreenshot(cdp, path.resolve(flags.path));
    }
    const after = await cdp.evaluate(`(() => {
      ${INSPECT_HELPERS}
      const el = document.querySelector('[data-composer-verify-target="1"]');
      if (!el) return null;
      el.removeAttribute("data-composer-verify-target");
      return {
        role: verifyRole(el),
        name: verifyName(el),
        pressed: el.getAttribute("aria-pressed"),
        disabled: el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true",
      };
    })()`);
    emit({
      ok: true,
      command: "click",
      before: controlSummary(before),
      after,
    });
  });
}

async function commandFill(flags) {
  const role = requireFlag(flags, "role");
  const name = requireFlag(flags, "name");
  const value = requireFlag(flags, "value");
  await withApp(async (cdp) => {
    await locate(cdp, role, name);
    await cdp.evaluate(
      `document.querySelector('[data-composer-verify-target="1"]')?.focus()`,
    );
    const selectAll = process.platform === "darwin" ? "Meta+a" : "Ctrl+a";
    await dispatchKey(cdp, selectAll);
    await cdp.send("Input.insertText", { text: value });
    await dispatchKey(cdp, "Enter");
    emit({ ok: true, command: "fill", role, name, value });
  });
}

async function commandDrop(flags) {
  const filePath = path.resolve(requireFlag(flags, "path"));
  const type = DROP_TYPES[path.extname(filePath).toLowerCase()];
  if (!type) {
    fail(`Can't drop ${path.basename(filePath)}.`, `Use one of ${Object.keys(DROP_TYPES).join(", ")}.`);
  }
  if (flags.at && !["start", "middle"].includes(flags.at)) {
    fail(`Unknown place ${flags.at}.`, "Use --at start or --at middle.");
  }
  const bytes = fs.readFileSync(filePath);
  const { dropFile } = await import(controlsModule);
  await withApp(async (cdp) => {
    // The song tests drop files the same way, through Puppeteer.
    const page = { evaluate: (fn, ...args) => cdp.evaluate(`(${fn})(...${JSON.stringify(args)})`) };
    const names = async () => (await snapshotControls(cdp)).map(({ role, name }) => `${role} "${name}"`);
    const before = await names();
    await dropFile(page, { name: path.basename(filePath), type, bytes }, flags.at);
    // Reading the file, finding its tempo and drawing it take a moment.
    let added = [];
    for (let tries = 0; tries < 50 && !added.some((name) => name.startsWith("group")); tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      added = (await names()).filter((name) => !before.includes(name));
    }
    if (added.length === 0) {
      fail(`Nothing appeared after dropping ${path.basename(filePath)}.`, "Take a screenshot and look for an error message.");
    }
    emit({ ok: true, command: "drop", file: filePath, added });
  });
}

async function commandDrag(flags) {
  const role = requireFlag(flags, "role");
  const name = requireFlag(flags, "name");
  const by = flags.by?.split(",").map(Number);
  if (by ? by.length !== 2 || !by.every(Number.isFinite) : !flags["to-name"]) {
    fail("drag needs a destination.", "Pass --to-role and --to-name, or --by x,y in pixels, such as --by 192,0.");
  }
  await withApp(async (cdp) => {
    const to = by ? null : await locate(cdp, requireFlag(flags, "to-role"), flags["to-name"]);
    const from = await locate(cdp, role, name);
    const target = to ?? { x: from.x + by[0], y: from.y + by[1] };
    const mouse = (type, x, y, buttons) =>
      cdp.send("Input.dispatchMouseEvent", {
        type,
        x,
        y,
        button: type === "mouseMoved" ? "none" : "left",
        buttons,
        clickCount: 1,
      });
    await mouse("mouseMoved", from.x, from.y, 0);
    await mouse("mousePressed", from.x, from.y, 1);
    const steps = 20;
    for (let step = 1; step <= steps; step += 1) {
      const part = step / steps;
      await mouse("mouseMoved", from.x + (target.x - from.x) * part, from.y + (target.y - from.y) * part, 1);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
    await mouse("mouseReleased", target.x, target.y, 0);
    await new Promise((resolve) => setTimeout(resolve, 300));
    // How far the control itself went, which can differ from the mouse through snapping.
    const movedBy = await cdp.evaluate(`(() => {
      const box = document.querySelector('[data-composer-verify-target="1"]')?.getBoundingClientRect();
      return box
        ? [box.x + box.width / 2 - ${from.x}, box.y + box.height / 2 - ${from.y}].map(Math.round)
        : null;
    })()`);
    const shotPath = flags.path ? path.resolve(flags.path) : null;
    if (shotPath) await writeScreenshot(cdp, shotPath);
    emit({
      ok: true,
      command: "drag",
      from: controlSummary(from),
      to: to ? controlSummary(to) : null,
      movedBy,
      path: shotPath,
    });
  });
}

async function commandPress(rest, flags) {
  if (rest.length === 0) fail("press needs a key.", "Example: press Space");
  await withApp(async (cdp) => {
    for (const chord of rest) {
      await dispatchKey(cdp, chord);
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    const shotPath = flags.path ? path.resolve(flags.path) : null;
    const bytes = shotPath ? await writeScreenshot(cdp, shotPath) : null;
    emit({ ok: true, command: "press", key: rest.join(" "), path: shotPath, bytes });
  });
}

async function commandWait() {
  await withApp(async (cdp) => {
    await cdp.evaluate(
      `new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))`,
      true,
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    emit({ ok: true, command: "wait-settle" });
  });
}

async function main() {
  const { command, rest, flags } = parseArgs(process.argv.slice(2));
  if (!command || flags.help || command === "help") {
    process.stdout.write(HELP);
    return;
  }
  if (command === "launch") await commandLaunch(flags);
  else if (command === "doctor") await commandDoctor();
  else if (command === "info") {
    const state = readState();
    if (!state) fail("No verification instance is recorded.", "Run launch, then info.");
    emit({ ok: true, command: "info", ...state, processUp: instanceAlive(state) });
  } else if (command === "snapshot") await commandSnapshot(flags);
  else if (command === "screenshot") await commandScreenshot(flags);
  else if (command === "click") await commandClick(flags);
  else if (command === "fill") await commandFill(flags);
  else if (command === "drop") await commandDrop(flags);
  else if (command === "drag") await commandDrag(flags);
  else if (command === "press") await commandPress(rest, flags);
  else if (command === "wait-settle") await commandWait();
  else if (command === "cleanup") await commandCleanup(flags);
  else fail(`Unknown command ${command}.`, "See --help.");
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error), "See --help and the forge.log for this run.");
});
