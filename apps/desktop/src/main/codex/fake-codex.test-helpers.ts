import { EventEmitter } from "node:events";
import { createInterface } from "node:readline";
import { PassThrough } from "node:stream";

import type { CodexProcess } from "./codex-app-server";

interface Message {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: unknown;
}

const ANSWERS: Record<string, unknown> = {
  initialize: { userAgent: "composer/0.178.0 (Mac OS 27.2.1; arm64)" },
  "thread/inject_items": {},
  "thread/unsubscribe": {},
  "turn/interrupt": {},
  "turn/steer": {},
  "account/read": { account: { type: "chatgpt" } },
};

/** Stands in for `codex app-server`: keeps what it was asked, and answers as the test wants. */
export class FakeCodex {
  /** Everything after the start, in order. */
  readonly asked: { method: string; params: Record<string, unknown> }[] = [];
  starts = 0;
  stops = 0;
  /** Goes before the fixed answers. Throw to refuse, or return a promise to keep Composer waiting. */
  answer: (method: string, params: Record<string, unknown>) => unknown = () => undefined;
  private output = new PassThrough();
  private events = new EventEmitter();
  private threads = 0;
  private turns = 0;
  private readonly results = new Map<number, (message: Message) => void>();

  readonly start = async (): Promise<CodexProcess> => {
    this.starts += 1;
    const input = new PassThrough();
    const output = new PassThrough();
    const events = new EventEmitter();
    this.output = output;
    this.events = events;
    createInterface({ input }).on("line", (line) => void this.read(JSON.parse(line) as Message));
    return {
      stdin: input,
      stdout: output,
      kill: () => {
        this.stops += 1;
        events.emit("exit");
      },
      once: events.once.bind(events),
    } as unknown as CodexProcess;
  };

  methods = () => this.asked.map(({ method }) => method);
  paramsOf = (method: string) => this.asked.filter((each) => each.method === method).map(({ params }) => params);

  exit(): void {
    this.events.emit("exit");
  }

  notify(method: string, params: object): void {
    this.send({ method, params });
  }

  /** Asks Composer for something, as Codex does for a tool. */
  ask(id: number, method: string, params: object): Promise<Message> {
    return new Promise((resolve) => {
      this.results.set(id, resolve);
      this.send({ id, method, params });
    });
  }

  private send(message: object): void {
    this.output.write(`${JSON.stringify(message)}\n`);
  }

  private async read({ id, method, params = {}, ...rest }: Message): Promise<void> {
    if (method === undefined) {
      this.results.get(id!)?.(rest);
      return;
    }
    if (id === undefined) return;
    if (method !== "initialize" && method !== "account/read") this.asked.push({ method, params });
    try {
      this.send({ id, result: (await this.answer(method, params)) ?? this.standardAnswer(method) });
    } catch (error) {
      this.send({ id, error: { message: (error as Error).message } });
    }
  }

  private standardAnswer(method: string): unknown {
    if (method === "thread/start") return { thread: { id: `thread-${(this.threads += 1)}` } };
    if (method === "turn/start") return { turn: { id: `turn-${(this.turns += 1)}` } };
    return ANSWERS[method];
  }
}
