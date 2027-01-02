import { spawn } from "node:child_process";
import { access, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

import { z } from "zod";

import type { CodexStatus } from "@composer/desktop/shared/codex";

import { CodexAppServer, CodexError, type CodexProcess } from "./codex-app-server";
import { CodexChat } from "./codex-chat";
import { CodexSound } from "./codex-sound";
import { CODEX_CONFIG } from "./codex-config";
import { findCodex } from "./find-codex";

const accountSchema = z.object({ account: z.object({ type: z.string() }).nullable() });

export interface CodexDeps {
  /** Composer's own folder for Codex. */
  folder: string;
  appVersion: string;
  /** Where Codex keeps the user's login. */
  userFolder?: string;
  startProcess?: () => Promise<CodexProcess>;
}

/**
 * The user's own Codex, which answers chat and makes sounds on their ChatGPT plan. Composer never reads
 * the login: a link to it in Composer's folder lets Codex use it, and keep it fresh, from there.
 */
export class Codex {
  readonly chat: CodexChat;
  readonly sound: CodexSound;
  private readonly server: CodexAppServer;
  private readonly login: string;
  private readonly userLogin: string;

  constructor(private readonly deps: CodexDeps) {
    this.login = path.join(deps.folder, "auth.json");
    this.userLogin = path.join(deps.userFolder ?? process.env.CODEX_HOME ?? path.join(homedir(), ".codex"), "auth.json");
    this.server = new CodexAppServer(deps.startProcess ?? (() => this.startProcess()), deps.appVersion);
    this.chat = new CodexChat(this.server);
    this.sound = new CodexSound(this.server, this.chat);
  }

  /** Connected for as long as the link to the login works. */
  async getStatus(): Promise<CodexStatus> {
    return { configured: await access(this.login).then(() => true, () => false) };
  }

  async connect(): Promise<CodexStatus> {
    const isSignedIn = await access(this.userLogin).then(() => true, () => false);
    if (!isSignedIn) {
      throw new CodexError("Codex is not signed in on this computer. Install it, run codex login in a terminal, and try again.");
    }
    await this.disconnect();
    await mkdir(this.deps.folder, { recursive: true });
    await symlink(this.userLogin, this.login);
    try {
      const { account } = accountSchema.parse(await this.server.request("account/read", {}));
      // A key is billed by the token, and can't make sounds.
      if (account?.type !== "chatgpt") {
        throw new CodexError("Codex is not signed in with a ChatGPT account. Run codex login in a terminal, and try again.");
      }
    } catch (error) {
      await this.disconnect();
      throw error;
    }
    return this.getStatus();
  }

  /** Takes away only Composer's link, so Codex itself stays signed in. */
  async disconnect(): Promise<CodexStatus> {
    await this.server.stop();
    await rm(this.login, { force: true });
    return this.getStatus();
  }

  /** For when Composer quits. */
  stop(): Promise<void> {
    return this.server.stop();
  }

  private async startProcess(): Promise<CodexProcess> {
    const program = await findCodex();
    if (!program) throw new CodexError("Codex was not found on this computer. Install it, and try again.");
    const { folder } = this.deps;
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, "config.toml"), CODEX_CONFIG);
    // The plan pays, and never a key that is around for something else.
    const { OPENAI_API_KEY: _openAiKey, CODEX_API_KEY: _codexKey, ...env } = process.env;
    return spawn(program.file, ["app-server"], {
      cwd: folder,
      env: { ...env, PATH: program.searchPath, CODEX_HOME: folder },
      stdio: ["pipe", "pipe", "ignore"],
    });
  }
}
