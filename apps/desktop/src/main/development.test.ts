import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { developmentPayment, developmentServer, loadEnvironmentFiles } from "./development";

let directory: string;
beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), "composer-env-"));
});
afterEach(() => rmSync(directory, { recursive: true }));

it("prefers what is already set, then .env.local, then .env", () => {
  writeFileSync(path.join(directory, ".env.local"), 'A=local\nB="local"\nC=\n');
  writeFileSync(path.join(directory, ".env"), "A=shared\nB=shared\nC=shared\nD=shared\n");
  const env: NodeJS.ProcessEnv = { A: "shell" };
  loadEnvironmentFiles(directory, env);
  expect(env).toEqual({ A: "shell", B: "local", C: "shared", D: "shared" });
});

it("needs no file", () => {
  const env: NodeJS.ProcessEnv = {};
  loadEnvironmentFiles(directory, env);
  expect(env).toEqual({});
});

it.each([
  [undefined, "https://heycomposer.com"],
  ["", "https://heycomposer.com"],
  ["http://localhost:3000", "http://localhost:3000"],
  ["off", undefined],
])("with the server set to %j, uses %j", (address, server) => {
  expect(developmentServer(address)).toBe(server);
});

it.each([
  [{ OPENAI_API_KEY: "sk" }, "keys"],
  [{ GOOGLE_API_KEY: "g" }, "keys"],
  [{ OPENAI_API_KEY: "", GEMINI_API_KEY: " " }, "credits"],
  // The chat would have no key to use.
  [{ ELEVENLABS_API_KEY: "e" }, "credits"],
] as const)("with %j, %s pay", (env, payment) => {
  expect(developmentPayment(env)).toBe(payment);
});
