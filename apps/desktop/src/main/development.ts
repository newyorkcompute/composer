import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import type { AiPayment } from "../shared/credits";

const LIVE_SERVER = "https://heycomposer.com";
const CHAT_KEYS = ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY"];

/** Reads .env.local, then .env. What is already set stays, so the first one to name a value wins. */
export function loadEnvironmentFiles(directory: string, env: NodeJS.ProcessEnv = process.env): void {
  for (const name of [".env.local", ".env"]) {
    const file = path.join(directory, name);
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!match || env[match[1]]) continue;
      env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
    }
  }
}

/** Development uses the live accounts unless told otherwise. "off" hides accounts, as for tests. */
export function developmentServer(address: string | undefined): string | undefined {
  return address === "off" ? undefined : address || LIVE_SERVER;
}

/** A developer's own keys pay when there are any, so that trying things out costs no credits. */
export function developmentPayment(env: NodeJS.ProcessEnv = process.env): AiPayment {
  return CHAT_KEYS.some((key) => env[key]?.trim()) ? "keys" : "credits";
}
