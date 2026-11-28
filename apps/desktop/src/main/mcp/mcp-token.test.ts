import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { loadOrCreateMcpToken, mcpTokensMatch } from "./mcp-token";

describe("MCP token", () => {
  const directories: string[] = [];

  afterEach(() => {
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("creates a stable token that is only readable by the user", () => {
    const directory = mkdtempSync(path.join(tmpdir(), "composer-mcp-"));
    directories.push(directory);
    const first = loadOrCreateMcpToken(directory);
    const second = loadOrCreateMcpToken(directory);
    expect(second).toBe(first);
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(statSync(path.join(directory, "mcp-editor-token")).mode & 0o777).toBe(
      0o600,
    );
  });

  it("compares tokens without accepting a different length", () => {
    expect(mcpTokensMatch("same-token", "same-token")).toBe(true);
    expect(mcpTokensMatch("same-token", "other-token")).toBe(false);
    expect(mcpTokensMatch("short", "much-longer-token")).toBe(false);
  });
});
