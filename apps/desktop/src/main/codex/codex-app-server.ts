import type { ChildProcessByStdio } from "node:child_process";
import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";

import { z } from "zod";

export type CodexProcess = Pick<
  ChildProcessByStdio<Writable, Readable, null>,
  "stdin" | "stdout" | "kill" | "once"
>;

/** Follows one conversation. */
export interface CodexThreadListener {
  notify(method: string, params: unknown): void;
  /** Answers a tool of ours. Codex waits for it. */
  callTool(callId: string): Promise<unknown>;
  /** Codex stopped, and the conversation is gone. */
  close(error: Error): void;
}

/** A failure that Codex or OpenAI reported. */
export class CodexError extends Error {
  /** Like the code of a failed `fetch`, when the connection to OpenAI is the problem. */
  readonly code?: string;

  constructor(message: string, code?: string) {
    super(message);
    this.name = "CodexError";
    this.code = code;
  }
}

const turnErrorSchema = z.object({ message: z.string(), codexErrorInfo: z.unknown().optional() });

/** Why a turn failed. */
export function toCodexError(error: unknown): CodexError {
  const { data } = turnErrorSchema.safeParse(error);
  if (!data) return new CodexError("Codex gave no reason.");
  const info = data.codexErrorInfo;
  const kind = typeof info === "object" && info !== null ? Object.keys(info)[0] : info;
  switch (kind) {
    case "unauthorized":
      return new CodexError("Codex is signed out. Sign in to Codex again, and then connect it under Settings → API keys.");
    case "httpConnectionFailed":
    case "responseStreamConnectionFailed":
      return new CodexError(data.message, "ENETUNREACH");
    case "responseStreamDisconnected":
      return new CodexError(data.message, "ECONNRESET");
    default:
      return new CodexError(data.message);
  }
}

/** Older ones may not report when an answer ends, and then chat would wait forever. */
const MIN_MINOR_VERSION = 178;

/** Codex names itself like "composer/0.178.0 (Mac OS 27.2.1; arm64)", after the app that started it. */
function assertVersion(initialized: unknown): void {
  const { userAgent } = z.object({ userAgent: z.string() }).parse(initialized);
  const [, version, major, minor] = /^[^/]+\/((\d+)\.(\d+)\S*)/.exec(userAgent) ?? [];
  if (Number(major) === 0 && Number(minor) < MIN_MINOR_VERSION) {
    throw new CodexError(`Codex ${version} is too old for Composer. Update it to 0.${MIN_MINOR_VERSION} or newer, and try again.`);
  }
}

const accountSchema = z.object({ account: z.object({ type: z.string() }).nullable() });

/** A key is billed by the token, and can't make sounds. Someone can switch to one at any time. */
function assertPlan(signedIn: unknown): void {
  if (accountSchema.parse(signedIn).account?.type !== "chatgpt") {
    throw new CodexError("Codex is not signed in with a ChatGPT account. Run codex login in a terminal, and try again.");
  }
}

const START_TIMEOUT_MS = 30_000;

const messageSchema = z.object({
  id: z.union([z.number(), z.string()]).optional(),
  method: z.string().optional(),
  params: z.unknown().optional(),
  result: z.unknown().optional(),
  error: z.object({ message: z.string() }).optional(),
});

const threadParamsSchema = z.object({ threadId: z.string() });
const toolCallSchema = z.object({ threadId: z.string(), callId: z.string() });

interface Waiting {
  resolve(result: unknown): void;
  reject(error: Error): void;
}

class Connection {
  /** Done once this Codex can be used, on a plan. */
  readonly ready: Promise<void>;
  readonly listeners = new Map<string, CodexThreadListener>();
  private readonly waiting = new Map<number, Waiting>();
  private lastId = 0;
  private closedBy: Error | null = null;

  constructor(
    private readonly child: CodexProcess,
    appVersion: string,
    private readonly onClose: () => void,
  ) {
    createInterface({ input: child.stdout }).on("line", (line) => this.read(line));
    child.once("error", (error: Error) => this.close(new CodexError(`Codex could not start. ${error.message}`)));
    child.once("exit", () => this.close());
    // A write to a process that has just stopped. "exit" reports it.
    child.stdin.on("error", () => undefined);
    this.ready = this.prepare(appVersion);
    // Everyone who waits for it gets the error.
    this.ready.catch(() => undefined);
  }

  private async prepare(appVersion: string): Promise<void> {
    const timer = setTimeout(() => this.stop(new CodexError("Codex took too long to start. Try again.")), START_TIMEOUT_MS);
    try {
      assertVersion(
        await this.request("initialize", {
          clientInfo: { name: "composer", title: "Composer", version: appVersion },
          capabilities: { experimentalApi: true },
        }),
      );
      this.send({ method: "initialized" });
      assertPlan(await this.request("account/read", {}));
    } catch (error) {
      this.stop();
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  request(method: string, params: unknown): Promise<unknown> {
    if (this.closedBy) return Promise.reject(this.closedBy);
    const id = (this.lastId += 1);
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.send({ id, method, params });
    });
  }

  send(message: object): void {
    this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  stop(error?: Error): void {
    this.close(error);
    this.child.kill();
  }

  private close(error: Error = new CodexError("Codex stopped. Try again.")): void {
    if (this.closedBy) return;
    this.closedBy = error;
    this.onClose();
    for (const { reject } of this.waiting.values()) reject(error);
    for (const listener of this.listeners.values()) listener.close(error);
  }

  private read(line: string): void {
    let message;
    try {
      message = messageSchema.parse(JSON.parse(line));
    } catch {
      return;
    }
    const { id, method, params, result, error } = message;
    if (method === undefined) {
      const waiting = this.waiting.get(Number(id));
      this.waiting.delete(Number(id));
      if (error) waiting?.reject(new CodexError(error.message));
      else waiting?.resolve(result);
    } else if (id === undefined) {
      const { data } = threadParamsSchema.safeParse(params);
      if (data) this.listeners.get(data.threadId)?.notify(method, params);
    } else {
      void this.answer(id, method, params);
    }
  }

  /** Codex also asks for things such as running a command, which the chat of a music app never may. */
  private async answer(id: number | string, method: string, params: unknown): Promise<void> {
    const { data } = toolCallSchema.safeParse(params);
    const listener = method === "item/tool/call" && data ? this.listeners.get(data.threadId) : undefined;
    if (!data || !listener) {
      this.send({ id, error: { code: -32_601, message: "Composer does not allow this." } });
      return;
    }
    this.send({ id, result: await listener.callTool(data.callId) });
  }
}

/** A conversation in one run of Codex. Once that has stopped, asking it for more fails and starts nothing. */
export class CodexConversation {
  constructor(
    private readonly connection: Connection,
    private readonly threadId: string,
  ) {}

  request(method: string, params: object = {}): Promise<unknown> {
    return this.connection.request(method, { threadId: this.threadId, ...params });
  }

  async end(): Promise<void> {
    this.connection.listeners.delete(this.threadId);
    await this.request("thread/unsubscribe");
  }
}

/**
 * Talks to `codex app-server`, which is how other apps use Codex with the ChatGPT plan of whoever is
 * signed in to it. It starts with the first conversation, and again after it stopped.
 * @see https://developers.openai.com/codex/app-server
 */
export class CodexAppServer {
  private connection: Promise<Connection> | null = null;

  constructor(
    private readonly startProcess: () => Promise<CodexProcess>,
    private readonly appVersion: string,
  ) {}

  /** Starts Codex if it isn't running, and fails when it can't be used. */
  async start(): Promise<void> {
    await this.connect();
  }

  /** Starts a conversation that Codex forgets when it stops. */
  async startThread(params: object, listener: CodexThreadListener): Promise<CodexConversation> {
    const connection = await this.connect();
    const { thread } = z
      .object({ thread: z.object({ id: z.string() }) })
      .parse(await connection.request("thread/start", { ...params, ephemeral: true }));
    connection.listeners.set(thread.id, listener);
    return new CodexConversation(connection, thread.id);
  }

  /** Also while it is still starting. The next conversation starts it again. */
  async stop(): Promise<void> {
    const connection = this.connection;
    this.connection = null;
    (await connection?.catch(() => null))?.stop();
  }

  private async connect(): Promise<Connection> {
    const connection = await (this.connection ??= this.open());
    await connection.ready;
    return connection;
  }

  private open(): Promise<Connection> {
    const forget = () => {
      if (this.connection === opening) this.connection = null;
    };
    const opening = this.startProcess().then((child) => new Connection(child, this.appVersion, forget));
    opening.catch(forget);
    return opening;
  }
}
