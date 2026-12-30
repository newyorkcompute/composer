import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";

import {
  engineReportSchema,
  type EngineStatus,
  type OfflineReply,
  type PluginReport,
} from "@composer/engine";
import { z } from "zod";

import type { InstalledPlugin, NativeEngineSetting } from "../shared/native-engine";
import { findPlugins } from "./find-plugins";
import { OfflineEngine } from "./offline-engine";

/**
 * The engine reports about 60 times a second. A plugin that takes long to load holds the reports up
 * while the song plays on, so a shorter silence is no reason to end it.
 */
const MAX_SILENT_SECONDS = 20;

const storedSettingSchema = z.object({ enabled: z.boolean() });

/** Where macOS keeps VST3 plugins, for everyone and for this user. */
const PLUGIN_FOLDERS = ["/", os.homedir()].map((root) =>
  path.join(root, "Library/Audio/Plug-Ins/VST3"),
);

interface NativeEngineServiceOptions {
  userDataDirectory: string;
  enginePath: string;
  /** `muted` and `clock` make no sound, for tests. */
  output?: string;
  pluginFolders?: readonly string[];
}

interface EngineListeners {
  onStatus: (status: EngineStatus) => void;
  onPlugin: (report: PluginReport) => void;
  /** It has crashed or hung, or could not start. */
  onExit: () => void;
}

/** Runs the native engine in a process of its own, and passes messages to and from the window. */
export class NativeEngineService {
  private readonly settingFile: string;
  private readonly enginePath: string;
  private readonly output: string;
  private readonly pluginFolders: readonly string[];
  private plugins: Promise<InstalledPlugin[]> | null = null;
  private child: ChildProcessWithoutNullStreams | null = null;
  /** For exports, which run beside the one that plays. */
  private offline = new Map<number, OfflineEngine>();
  private nextOfflineId = 1;

  constructor({
    userDataDirectory,
    enginePath,
    output = "speakers",
    pluginFolders = PLUGIN_FOLDERS,
  }: NativeEngineServiceOptions) {
    this.settingFile = path.join(userDataDirectory, "native-engine.json");
    this.enginePath = enginePath;
    this.output = output;
    this.pluginFolders = pluginFolders;
  }

  async getSetting(): Promise<NativeEngineSetting> {
    const isAvailable = existsSync(this.enginePath);
    return { isAvailable, isEnabled: isAvailable && (await this.readStored()) };
  }

  async setEnabled(enabled: boolean): Promise<void> {
    await mkdir(path.dirname(this.settingFile), { recursive: true });
    await writeFile(this.settingFile, JSON.stringify({ version: 1, enabled }), "utf8");
  }

  /** Looks once, since each plugin takes a moment. New ones show up after a restart. */
  listPlugins(): Promise<InstalledPlugin[]> {
    this.plugins ??= findPlugins(this.enginePath, this.pluginFolders);
    return this.plugins;
  }

  /** Does nothing if the engine has ended, which the window hears about on its own. */
  send(message: Uint8Array): void {
    this.child?.stdin.write(message);
  }

  /** Ends all engines. */
  stop(): void {
    this.stopLive();
    for (const id of this.offline.keys()) this.stopOffline(id);
  }

  startOffline(): number {
    const id = this.nextOfflineId++;
    this.offline.set(id, new OfflineEngine(this.enginePath));
    return id;
  }

  async sendOffline(id: number, message: Uint8Array): Promise<OfflineReply> {
    const engine = this.offline.get(id);
    if (!engine) throw new Error("That audio engine has been stopped.");
    return engine.send(message);
  }

  stopOffline(id: number): void {
    this.offline.get(id)?.stop();
    this.offline.delete(id);
  }

  private stopLive(): void {
    const child = this.child;
    this.child = null;
    child?.kill();
  }

  /** Ends the live engine that is running, if any. */
  start({ onStatus, onPlugin, onExit }: EngineListeners): void {
    this.stopLive();
    const child = spawn(this.enginePath, [`--output=${this.output}`], { stdio: "pipe" });
    let silentSeconds = 0;
    // Counts ticks rather than the time, which goes on while the computer sleeps.
    const watch = setInterval(() => {
      silentSeconds += 1;
      if (silentSeconds < MAX_SILENT_SECONDS) return;
      console.error("The audio engine stopped answering.");
      child.kill("SIGKILL");
    }, 1000);
    createInterface(child.stdout).on("line", (line) => {
      silentSeconds = 0;
      if (this.child !== child) return;
      try {
        const report = engineReportSchema.parse(JSON.parse(line));
        if ("plugin" in report) onPlugin(report.plugin);
        else onStatus(report);
      } catch (error) {
        console.error("The audio engine sent a report that makes no sense.", error);
        child.kill();
      }
    });
    child.stderr.on("data", (text: Buffer) => console.error(text.toString().trimEnd()));
    const handleEnd = () => {
      clearInterval(watch);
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

  /** On until someone turns it off. */
  private async readStored(): Promise<boolean> {
    try {
      return storedSettingSchema.parse(JSON.parse(await readFile(this.settingFile, "utf8"))).enabled;
    } catch {
      return true;
    }
  }
}
