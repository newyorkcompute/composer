import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";

import { engineStatusSchema, type EngineStatus } from "@composer/engine";
import { z } from "zod";

import type { NativeEngineSetting } from "../shared/native-engine";

const storedSettingSchema = z.object({ enabled: z.boolean() });

interface NativeEngineServiceOptions {
  userDataDirectory: string;
  enginePath: string;
  /** `muted` and `clock` make no sound, for tests. */
  output?: string;
}

interface EngineListeners {
  onStatus: (status: EngineStatus) => void;
  /** It has crashed, or could not start. */
  onExit: () => void;
}

/** Runs the native engine in a process of its own, and passes messages to and from the window. */
export class NativeEngineService {
  private readonly settingFile: string;
  private readonly enginePath: string;
  private readonly output: string;
  private child: ChildProcessWithoutNullStreams | null = null;

  constructor({ userDataDirectory, enginePath, output = "speakers" }: NativeEngineServiceOptions) {
    this.settingFile = path.join(userDataDirectory, "native-engine.json");
    this.enginePath = enginePath;
    this.output = output;
  }

  async getSetting(): Promise<NativeEngineSetting> {
    const isAvailable = existsSync(this.enginePath);
    return { isAvailable, isEnabled: isAvailable && (await this.readStored()) };
  }

  async setEnabled(enabled: boolean): Promise<void> {
    await mkdir(path.dirname(this.settingFile), { recursive: true });
    await writeFile(this.settingFile, JSON.stringify({ version: 1, enabled }), "utf8");
  }

  /** Does nothing if the engine has ended, which the window hears about on its own. */
  send(message: Uint8Array): void {
    this.child?.stdin.write(message);
  }

  stop(): void {
    const child = this.child;
    this.child = null;
    child?.kill();
  }

  /** Ends the engine that is running, if any. */
  start({ onStatus, onExit }: EngineListeners): void {
    this.stop();
    const child = spawn(this.enginePath, [`--output=${this.output}`], { stdio: "pipe" });
    createInterface(child.stdout).on("line", (line) => {
      if (this.child !== child) return;
      try {
        onStatus(engineStatusSchema.parse(JSON.parse(line)));
      } catch (error) {
        console.error("The audio engine sent a report that makes no sense.", error);
        child.kill();
      }
    });
    child.stderr.on("data", (text: Buffer) => console.error(text.toString().trimEnd()));
    const handleEnd = () => {
      if (this.child !== child) return;
      this.child = null;
      onExit();
    };
    child.once("error", handleEnd);
    child.once("exit", handleEnd);
    // Writing to an engine that has just ended fails. Its exit is handled above.
    child.stdin.on("error", () => {});
    this.child = child;
  }

  private async readStored(): Promise<boolean> {
    try {
      return storedSettingSchema.parse(JSON.parse(await readFile(this.settingFile, "utf8"))).enabled;
    } catch {
      return false;
    }
  }
}
