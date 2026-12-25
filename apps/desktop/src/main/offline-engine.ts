import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";

import { OfflineReplyReader, type OfflineReply } from "@composer/engine";

interface Waiting {
  resolve: (reply: OfflineReply) => void;
  reject: (error: Error) => void;
}

/** An engine without a device, which renders as fast as it can and answers every message. */
export class OfflineEngine {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly reader = new OfflineReplyReader();
  private waiting: Waiting[] = [];
  private hasEnded = false;

  constructor(enginePath: string) {
    this.child = spawn(enginePath, ["--offline"], { stdio: "pipe" });
    this.child.stdout.on("data", (bytes: Buffer) => {
      try {
        for (const reply of this.reader.read(bytes)) this.waiting.shift()?.resolve(reply);
      } catch (error) {
        console.error("The audio engine sent an answer that makes no sense.", error);
        this.stop();
      }
    });
    this.child.stderr.on("data", (text: Buffer) => console.error(text.toString().trimEnd()));
    this.child.once("error", () => this.handleEnd());
    // Not "exit", after which its last answers may still be on their way.
    this.child.once("close", () => this.handleEnd());
    // Writing to an engine that has just ended fails. Its end is handled above.
    this.child.stdin.on("error", () => {});
  }

  send(message: Uint8Array): Promise<OfflineReply> {
    return new Promise((resolve, reject) => {
      this.waiting.push({ resolve, reject });
      if (this.hasEnded) this.handleEnd();
      else this.child.stdin.write(message);
    });
  }

  stop(): void {
    this.child.kill();
    this.handleEnd();
  }

  private handleEnd(): void {
    this.hasEnded = true;
    for (const { reject } of this.waiting.splice(0)) reject(new Error("The audio engine has ended."));
  }
}
