import { EngineCommands, type EnginePlugin, type OfflineReply } from "@composer/engine";
import type { ComposerDesktopApi } from "../../../shared/ipc";
import { hearSound, type HeardSound } from "./plugin-sound";
import { pluginStateBytes } from "./plugins";
import { findText, SETTING_STEPS, toControls, type PluginControl } from "./plugin-values";

type Host = ComposerDesktopApi["nativeEngine"];

const SAMPLE_RATE = 48_000;
const PLUGIN_ID = 1;
const SILENCE_ID = 1;
/** Each look at a setting is closer. The last finds a number to more places than plugins show. */
const LOOKS = 3;

/** One note, long enough for most sounds to unfold, and then to fade. */
const NOTE = { startSeconds: 0.1, durationSeconds: 1.5, velocity: 0.8 };
const LISTEN_SECONDS = 3;
/** Some plugins take long to load, but one that takes longer than this may never answer. */
const MOST_WAIT_MS = 60_000;

interface PluginToOpen {
  plugin: EnginePlugin;
  /** As songs keep it. Without it, the plugin is as it comes. */
  state: string | undefined;
  /** Of the song, for sounds that follow it. */
  tempo: number;
}

async function beforeTimeout<Result>(answer: Promise<Result>): Promise<Result> {
  let timer: number | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error("it stopped answering")), MOST_WAIT_MS);
  });
  try {
    return await Promise.race([answer, timeout]);
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * A copy of a plugin in an engine of its own, to look at its settings, change them and hear what
 * that does, without disturbing the song.
 */
export class PluginWorkbench {
  private readonly commands = new EngineCommands(SAMPLE_RATE);
  private revision = 0;
  private latencySeconds = 0;

  constructor(
    private readonly host: Host,
    private readonly engineId: number,
    private readonly tempo: number,
  ) {}

  async load(plugin: EnginePlugin, state: string | undefined): Promise<void> {
    await this.send(this.commands.configure());
    for (const message of this.commands.addAudio(SILENCE_ID, { sides: [new Float32Array(1)] })) {
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- in order
      await this.send(message);
    }
    const bytes = state === undefined ? undefined : pluginStateBytes(state);
    await this.send(this.commands.addPlugin(PLUGIN_ID, plugin, bytes));
  }

  async controls(): Promise<PluginControl[]> {
    const { plugins } = await this.send(this.commands.listSettings(PLUGIN_ID));
    const settings = plugins.flatMap((report) => ("settings" in report ? report.settings : []));
    const ids = settings.map(({ id }) => id);
    return toControls(settings, await this.read(ids, { steps: SETTING_STEPS }));
  }

  /** Sets a control to what the plugin would show as `wanted`. Returns why not if it can't. */
  async change({ id, withUnit }: PluginControl, wanted: string): Promise<string | null> {
    let [from, to] = [0, 1];
    for (let look = 1; ; look += 1) {
      const step = (to - from) / SETTING_STEPS;
      const valueAt = (index: number) => Math.min(1, from + index * step);
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- each look depends on the last
      const [shown] = await this.read([id], { from, to, steps: SETTING_STEPS });
      const texts = shown!.map((text, index) => withUnit(text.trim(), valueAt(index)));
      const found = findText(wanted, texts);
      if ("problem" in found) return found.problem;
      const value = valueAt(found.step);
      if (found.isExact || look === LOOKS) {
        await this.send(this.commands.changeSetting(PLUGIN_ID, id, value));
        return null;
      }
      [from, to] = [Math.max(0, value - step), Math.min(1, value + step)];
    }
  }

  /** Plays one note. */
  async hear(pitch: number): Promise<HeardSound> {
    this.revision += 1;
    const track = { gain: Math.SQRT2, pan: 0, group: null, devices: [], holdBackSeconds: 0, sends: [] };
    const late = this.latencySeconds;
    const seconds = LISTEN_SECONDS + late;
    await this.send(
      this.commands.setScore({
        revision: this.revision,
        secondsPerBeat: 60 / this.tempo,
        endSeconds: seconds,
        cycle: null,
        masterGain: 1,
        masterDevices: [],
        latencySeconds: 0,
        groups: [],
        effects: [],
        tracks: [{ ...track, instrumentId: PLUGIN_ID }],
        regions: [],
        notes: [{ ...NOTE, track: 0, pitch }],
        isMetronomeOn: false,
        clicks: [],
        pulseAudioId: SILENCE_ID,
        accentAudioId: SILENCE_ID,
      }),
    );
    await this.send(this.commands.startOffline());
    const { samples } = await this.send(this.commands.render(seconds));
    // The same stretch of the note each time, even if a change makes the plugin sound later.
    const start = 2 * Math.round(late * SAMPLE_RATE);
    const sideOf = (side: 0 | 1) =>
      Float32Array.from({ length: (samples.length - start) / 2 }, (_, frame) => samples[start + 2 * frame + side]!);
    return hearSound([sideOf(0), sideOf(1)], SAMPLE_RATE);
  }

  /** The plugin's sound, as songs keep it. Has a change in it only once that was heard. */
  async save(): Promise<string> {
    const { plugins } = await this.send(this.commands.savePlugin(PLUGIN_ID));
    const state = plugins.flatMap((report) => ("state" in report ? [report.state] : [])).at(-1);
    if (!state) throw new Error("it didn't say how it is set");
    return state;
  }

  private async read(
    ids: readonly number[],
    range: { from?: number; to?: number; steps: number },
  ): Promise<string[][]> {
    const { plugins } = await this.send(this.commands.readSettings(PLUGIN_ID, ids, range));
    return plugins.flatMap((report) => ("texts" in report ? report.texts : []));
  }

  private async send(message: Uint8Array): Promise<OfflineReply> {
    const reply = await beforeTimeout(this.host.sendOffline(this.engineId, message));
    for (const report of reply.plugins) {
      if ("problem" in report) throw new Error(report.problem);
      if ("latencySeconds" in report) this.latencySeconds = report.latencySeconds;
    }
    return reply;
  }
}

export async function withPluginWorkbench<Result>(
  { plugin, state, tempo }: PluginToOpen,
  use: (workbench: PluginWorkbench) => Promise<Result>,
): Promise<Result> {
  const host = window.composer.nativeEngine;
  const engineId = await host.startOffline();
  try {
    const workbench = new PluginWorkbench(host, engineId, tempo);
    await workbench.load(plugin, state);
    return await use(workbench);
  } finally {
    void host.stopOffline(engineId);
  }
}
