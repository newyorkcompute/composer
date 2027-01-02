import { spawn } from "node:child_process";
import { access, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

import type { CodexStatus } from "@composer/desktop/shared/codex";

import { CodexAppServer, CodexError, type CodexProcess } from "./codex-app-server";
import { CodexChat } from "./codex-chat";
import { CodexSound } from "./codex-sound";
import { CODEX_CONFIG } from "./codex-config";
import { findCodex } from "./find-codex";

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
  /** Two windows can connect or disconnect at once, and both change the same link. */
  private changes: Promise<unknown> = Promise.resolve();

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

  connect(): Promise<CodexStatus> {
    return this.inTurn(() => this.link());
  }

  /** Takes away only Composer's link, so Codex itself stays signed in. */
  disconnect(): Promise<CodexStatus> {
    return this.inTurn(() => this.unlink());
  }

  /** For when Composer quits. */
  stop(): Promise<void> {
    return this.server.stop();
  }

  private inTurn(change: () => Promise<CodexStatus>): Promise<CodexStatus> {
    const changed = this.changes.then(change);
    this.changes = changed.catch(() => undefined);
    return changed;
  }

  private async link(): Promise<CodexStatus> {
    const isSignedIn = await access(this.userLogin).then(() => true, () => false);
    if (!isSignedIn) {
      throw new CodexError("Codex is not signed in on this computer. Install it, run codex login in a terminal, and try again.");
    }
    await this.unlink();
    await mkdir(this.deps.folder, { recursive: true });
    await symlink(this.userLogin, this.login);
    try {
      await this.server.start();
    } catch (error) {
      await this.unlink();
      throw error;
    }
    return this.getStatus();
  }

  private async unlink(): Promise<CodexStatus> {
    await this.server.stop();
    await rm(this.login, { force: true });
    return this.getStatus();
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
