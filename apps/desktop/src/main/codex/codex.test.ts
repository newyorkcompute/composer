import { lstat, mkdir, mkdtemp, readFile, readlink, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { generateText } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Codex } from "./codex";
import { FakeCodex } from "./fake-codex.test-helpers";
import { findCodex } from "./find-codex";

let root: string;
let login: string;
let program: FakeCodex;
let codex: Codex;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "composer-codex-"));
  login = path.join(root, "user", "auth.json");
  await mkdir(path.dirname(login));
  program = new FakeCodex();
  codex = new Codex({
    folder: path.join(root, "app"),
    userFolder: path.dirname(login),
    appVersion: "1.0.0",
    startProcess: program.start,
  });
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe("Codex", () => {
  it("connects with a link to the login, and takes only the link away again", async () => {
    await writeFile(login, "secret");
    expect(await codex.getStatus()).toEqual({ configured: false });
    expect(await codex.connect()).toEqual({ configured: true });
    // A copy would go stale, and sign the user out of Codex once it is renewed.
    expect(await readlink(path.join(root, "app", "auth.json"))).toBe(login);
    expect(await codex.connect()).toEqual({ configured: true });

    expect(await codex.disconnect()).toEqual({ configured: false });
    expect(await readFile(login, "utf8")).toBe("secret");
  });

  it("is no longer connected once the user signs out of Codex", async () => {
    await writeFile(login, "secret");
    await codex.connect();
    await rm(login);
    expect(await codex.getStatus()).toEqual({ configured: false });
  });

  it("says how to sign in when Codex is not", async () => {
    await expect(codex.connect()).rejects.toThrow("run codex login");
    expect(program.starts).toBe(0);
  });

  it.each([{ type: "apiKey" }, null])("refuses the account %o, which has no plan", async (account) => {
    await writeFile(login, "secret");
    program.answer = (method) => (method === "account/read" ? { account } : undefined);
    await expect(codex.connect()).rejects.toThrow("not signed in with a ChatGPT account");
    await expect(lstat(path.join(root, "app", "auth.json"))).rejects.toThrow("ENOENT");
  });
});

it("connects in two windows at once", async () => {
  await writeFile(login, "secret");
  await expect(Promise.all([codex.connect(), codex.connect()])).resolves.toEqual([{ configured: true }, { configured: true }]);
});

it("asks nothing of a Codex that was switched to a key after it was connected", async () => {
  await writeFile(login, "secret");
  await codex.connect();
  await codex.stop();
  program.answer = (method) => (method === "account/read" ? { account: { type: "apiKey" } } : undefined);
  const answer = generateText({ model: codex.chat.model("gpt-6.2-sol"), prompt: "Hi", maxRetries: 0 });
  await expect(answer).rejects.toThrow("not signed in with a ChatGPT account");
  expect(program.asked).toEqual([]);
});

describe("a Codex that never finishes starting", () => {
  beforeEach(async () => {
    await writeFile(login, "secret");
    program.answer = (method) => (method === "initialize" ? new Promise(() => undefined) : undefined);
  });
  afterEach(() => vi.useRealTimers());

  it("can be stopped", async () => {
    const connected = expect(codex.connect()).rejects.toThrow("Codex stopped.");
    await vi.waitFor(() => expect(program.starts).toBe(1));
    await codex.stop();
    await connected;
    expect(program.stops).toBeGreaterThan(0);
  });

  it("is given up on after a while", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const connected = expect(codex.connect()).rejects.toThrow("took too long to start");
    while (program.starts === 0) await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    await vi.advanceTimersByTimeAsync(30_000);
    await connected;
    expect(await codex.getStatus()).toEqual({ configured: false });
  });
});

it("asks for a newer Codex when this one is too old", async () => {
  await writeFile(login, "secret");
  program.answer = (method) => (method === "initialize" ? { userAgent: "composer/0.150.2 (Mac OS 27.2.1; arm64)" } : undefined);
  await expect(codex.connect()).rejects.toThrow("Codex 0.150.2 is too old for Composer.");
  expect(await codex.getStatus()).toEqual({ configured: false });
});

describe("findCodex", () => {
  it("looks through the folders of the user's shell", async () => {
    const [empty, folder] = [path.join(root, "empty"), path.join(root, "bin")];
    await mkdir(folder);
    await writeFile(path.join(folder, "codex"), "", { mode: 0o755 });
    const searchPath = [empty, folder].join(path.delimiter);
    expect(await findCodex(async () => searchPath)).toEqual({ file: path.join(folder, "codex"), searchPath });
  });
});
