import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const SHELL_TIMEOUT_MS = 10_000;
const MARK = "__composer__";

/** Comes with the ChatGPT app for Mac. */
const CHATGPT_APP_FOLDER = "/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin";

/** An app opened from the Dock doesn't get the folders that the user's shell looks in, so this asks the shell. */
async function readShellPath(): Promise<string> {
  const own = process.env.PATH ?? "";
  const shell = process.env.SHELL;
  if (!shell) return own;
  try {
    const { stdout } = await promisify(execFile)(shell, ["-ilc", `printf '${MARK}%s${MARK}' "$PATH"`], {
      timeout: SHELL_TIMEOUT_MS,
    });
    return stdout.split(MARK)[1] || own;
  } catch {
    return own;
  }
}

export interface CodexProgram {
  file: string;
  /** Codex from npm needs it to find Node. */
  searchPath: string;
}

/** Null when Codex is not installed. */
export async function findCodex(readPath = readShellPath): Promise<CodexProgram | null> {
  const searchPath = await readPath();
  for (const folder of [...searchPath.split(path.delimiter), CHATGPT_APP_FOLDER]) {
    const file = path.join(folder, "codex");
    const isProgram = path.isAbsolute(file) && (await access(file, constants.X_OK).then(() => true, () => false));
    if (isProgram) return { file, searchPath };
  }
  return null;
}
