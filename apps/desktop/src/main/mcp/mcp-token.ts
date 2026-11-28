import { randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const TOKEN_FILE = "mcp-editor-token";

/** 32 bytes of base64url, which is 43 characters without padding. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function loadOrCreateMcpToken(userDataDir: string): string {
  mkdirSync(userDataDir, { recursive: true });
  const filePath = path.join(userDataDir, TOKEN_FILE);
  try {
    const existing = readFileSync(filePath, "utf8").trim();
    if (TOKEN_PATTERN.test(existing)) return existing;
  } catch {
    // Missing or unreadable. Create a new token below.
  }
  const token = randomBytes(32).toString("base64url");
  writeFileSync(filePath, `${token}\n`, { encoding: "utf8", mode: 0o600 });
  chmodSync(filePath, 0o600);
  return token;
}

export function mcpTokensMatch(provided: string, expected: string): boolean {
  const providedBytes = Buffer.from(provided);
  const expectedBytes = Buffer.from(expected);
  if (providedBytes.length !== expectedBytes.length) return false;
  return timingSafeEqual(providedBytes, expectedBytes);
}
