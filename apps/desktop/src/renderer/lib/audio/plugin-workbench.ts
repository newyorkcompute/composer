import { EngineCommands, type EngineDevice, type EngineRegion, type OfflineReply, type PluginSetting } from "@composer/engine";
import type { KnobValue, PluginKnob, PluginSound } from "@composer/song/track-inserts";
import type { ComposerDesktopApi } from "../../../shared/ipc";
import type { InstalledPlugin } from "../../../shared/native-engine";
import { hearSound, type HeardSound } from "./plugin-sound";
import { pluginStateBytes } from "./plugins";
import { KICKSTART_CHOICES, KICKSTART_TRIGGERS, kickstartTrigger, withKickstartTrigger } from "./kickstart-trigger";
import { findText, SETTING_STEPS, toControls, valueShownAsIs, type PluginControl } from "./plugin-values";

type Host = ComposerDesktopApi["nativeEngine"];

const SAMPLE_RATE = 48_000;
const SILENCE_ID = 1;
const TONE_ID = 2;
const HIT_ID = 3;
/** Each look at a setting is closer. The last finds a number to more places than plugins show. */
const LOOKS = 3;

/** One note, long enough for most sounds to unfold, and then to fade. */
const NOTE = { startSeconds: 0.1, durationSeconds: 1.5, velocity: 0.8 };
const LISTEN_SECONDS = 3;
/** Not one of the plugin's own settings. */
const TRIGGER_ID = -1;
const TONE_SECONDS = 2;
const HIT_SECONDS = 0.1;
/** Off the beat at most tempos, to tell what follows them from what follows the tempo. */
const HITS_AT = [0.29, 0.97, 1.53];
/** Some plugins take long to load, but one that takes longer than this may never answer. */
const MOST_WAIT_MS = 60_000;

/** As a project file has it. */
const MAX_KNOB_NAME = 128;

interface PluginToOpen {
  plugin: InstalledPlugin;
  /** Its settings in the song. Without a state, the plugin is as it comes. */
  sound: Pick<PluginSound, "state" | "knobs">;
  /** What to play on an instrument. */
  pitch: number;
  /** Whether it listens to another track in the song, which an effect may need to do anything. */
  isListening: boolean;
  /** Of the song, for sounds that follow it. */
  tempo: number;
}

/** A steady chord with some hiss, so that most effects have something to change. */
function testTone(): Float32Array {
  let random = 1;
  return Float32Array.from({ length: TONE_SECONDS * SAMPLE_RATE }, (_, index) => {
    random = (random * 16_807) % 2_147_483_647;
    const saws = [110, 164.8, 277.2].map((hz) => 2 * (((index * hz) / SAMPLE_RATE) % 1) - 1);
    return 0.06 * (saws[0]! + saws[1]! + saws[2]!) + 0.04 * (random / 2_147_483_647 - 0.5);
  });
}

/** Like a kick drum. */
const testHit = () =>
  Float32Array.from({ length: HIT_SECONDS * SAMPLE_RATE }, (_, index) => {
    const seconds = index / SAMPLE_RATE;
    return 0.9 * Math.sin(2 * Math.PI * 60 * seconds) * Math.exp(-seconds / 0.03);
  });

const region = (track: number, audioId: number, startSeconds: number, durationSeconds: number): EngineRegion => ({
  track, audioId, startSeconds, durationSeconds, offsetSeconds: 0, isReversed: false, initialGain: 1, points: [],
});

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
  private pluginId = 0;
  /** Whether it says that it can listen to another track. */
  hasSidechain = false;

  constructor(
    private readonly host: Host,
    private readonly engineId: number,
    private readonly opened: PluginToOpen,
  ) {}

  async load(): Promise<void> {
    const { plugin, sound } = this.opened;
    await this.send(this.commands.configure());
    const audio: [id: number, side: Float32Array][] = [[SILENCE_ID, new Float32Array(1)]];
    if (plugin.kind === "effect") audio.push([TONE_ID, testTone()], [HIT_ID, testHit()]);
    for (const message of audio.flatMap(([id, side]) => [...this.commands.addAudio(id, { sides: [side] })])) {
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- in order
      await this.send(message);
    }
    await this.loadPlugin(sound.state);
    // The state can be from the middle of a curve.
    for (const { id, value } of sound.knobs ?? []) {
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- in order
      await this.send(this.commands.changeSetting(this.pluginId, id, value));
    }
  }

  /** Has it start again with another state. */
  async loadPlugin(state: string | undefined): Promise<void> {
    this.pluginId += 1;
    this.latencySeconds = 0;
    const bytes = state === undefined ? undefined : pluginStateBytes(state);
    await this.send(this.commands.addPlugin(this.pluginId, this.opened.plugin, bytes));
  }

  private async settings(): Promise<PluginSetting[]> {
    const { plugins } = await this.send(this.commands.listSettings(this.pluginId));
    return plugins.flatMap((report) => ("settings" in report ? report.settings : []));
  }

  /** Where all its knobs are now. */
  async knobValues(): Promise<KnobValue[]> {
    return (await this.settings()).map(({ id, value }) => ({ id, value }));
  }

  async controls(): Promise<PluginControl[]> {
    const settings = await this.settings();
    const ids = settings.map(({ id }) => id);
    const controls = toControls(settings, await this.read(ids, { steps: SETTING_STEPS }));
    const trigger = await this.triggerControl();
    if (!trigger) return controls;
    const named = controls.map((control): PluginControl => {
      const toName = KICKSTART_CHOICES.get(control.name);
      if (!toName) return control;
      const texts = control.texts.map(toName);
      return { ...control, now: toName(control.now), texts, options: [...new Set(texts)], withUnit: toName };
    });
    return [trigger, ...named];
  }

  private async triggerControl(): Promise<PluginControl | null> {
    if (!this.opened.plugin.name.startsWith("Kickstart")) return null;
    const trigger = await kickstartTrigger(await this.save());
    if (trigger === null) return null;
    const texts = KICKSTART_TRIGGERS;
    return { id: TRIGGER_ID, name: "Trigger", now: texts[trigger]!, value: 0, texts, options: texts, withUnit: (text) => text };
  }

  private async changeTrigger(wanted: string): Promise<string | null> {
    const found = findText(wanted, KICKSTART_TRIGGERS);
    if ("problem" in found) return found.problem;
    // What was changed before is only in the state once it was heard.
    await this.hear();
    await this.loadPlugin(await withKickstartTrigger(await this.save(), found.step));
    // It says how late it sounds only after that.
    await this.hear();
    return null;
  }

  /** Sets a control to what the plugin would show as `wanted`. Returns why not if it can't. */
  async change({ id, withUnit }: PluginControl, wanted: string): Promise<string | null> {
    if (id === TRIGGER_ID) return this.changeTrigger(wanted);
    let [from, to] = [0, 1];
    for (let look = 1; ; look += 1) {
      const step = (to - from) / SETTING_STEPS;
      const valueAt = (index: number) => Math.min(1, from + index * step);
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- each look depends on the last
      const [shown] = await this.read([id], { from, to, steps: SETTING_STEPS });
      const texts = shown!.map((text, index) => withUnit(text.trim(), valueAt(index)));
      const shownAsIs = look === 1 ? valueShownAsIs(wanted, texts) : null;
      if (shownAsIs !== null) {
        await this.send(this.commands.changeSetting(this.pluginId, id, shownAsIs));
        return null;
      }
      const found = findText(wanted, texts, from, to);
      if ("problem" in found) return found.problem;
      const value = valueAt(found.step);
      if (found.isExact || look === LOOKS) {
        await this.send(this.commands.changeSetting(this.pluginId, id, value));
        return null;
      }
      [from, to] = [Math.max(0, value - step), Math.min(1, value + step)];
    }
  }

  /** Plays one note on an instrument, or a tone through an effect. */
  async hear(): Promise<HeardSound> {
    const { plugin, pitch, isListening, tempo } = this.opened;
    const isEffect = plugin.kind === "effect";
    this.revision += 1;
    const track = { gain: Math.SQRT2, pan: 0, group: null, devices: [], holdBackSeconds: 0, sends: [] };
    const device: EngineDevice = {
      id: 1,
      type: "plugin",
      pluginId: this.pluginId,
      lateSeconds: 0,
      sidechain: isListening ? { track: 1, aheadSeconds: 0 } : undefined,
    };
    const late = this.latencySeconds;
    const seconds = LISTEN_SECONDS + late;
    await this.send(
      this.commands.setScore({
        revision: this.revision,
        secondsPerBeat: 60 / tempo,
        endSeconds: seconds,
        cycle: null,
        masterGain: 1,
        masterDevices: [],
        latencySeconds: 0,
        groups: [],
        effects: [],
        // The second one is only there to be listened to.
        tracks: isEffect
          ? [{ ...track, devices: [device] }, { ...track, gain: 0 }]
          : [{ ...track, instrumentId: this.pluginId }],
        regions: isEffect
          ? [region(0, TONE_ID, 0, TONE_SECONDS), ...HITS_AT.map((at) => region(1, HIT_ID, at, HIT_SECONDS))]
          : [],
        notes: isEffect ? [] : [{ ...NOTE, track: 0, pitch }],
        isMetronomeOn: false,
        clicks: [],
        pulseAudioId: SILENCE_ID,
        accentAudioId: SILENCE_ID,
      }),
    );
    await this.send(this.commands.startOffline());
    const { samples } = await this.send(this.commands.render(seconds));
    // The same stretch of the sound each time, even if a change makes the plugin sound later.
    const start = 2 * Math.round(late * SAMPLE_RATE);
    const sideOf = (side: 0 | 1) =>
      Float32Array.from({ length: (samples.length - start) / 2 }, (_, frame) => samples[start + 2 * frame + side]!);
    return hearSound([sideOf(0), sideOf(1)], SAMPLE_RATE);
  }

  /** The plugin's sound, as songs keep it. Has a change in it only once that was heard. */
  async save(): Promise<string> {
    const { plugins } = await this.send(this.commands.savePlugin(this.pluginId));
    const state = plugins.flatMap((report) => ("state" in report ? [report.state] : [])).at(-1);
    if (!state) throw new Error("it didn't say how it is set");
    return state;
  }

  private async read(
    ids: readonly number[],
    range: { from?: number; to?: number; steps: number },
  ): Promise<string[][]> {
    const { plugins } = await this.send(this.commands.readSettings(this.pluginId, ids, range));
    return plugins.flatMap((report) => ("texts" in report ? report.texts : []));
  }

  private async send(message: Uint8Array): Promise<OfflineReply> {
    const reply = await beforeTimeout(this.host.sendOffline(this.engineId, message));
    for (const report of reply.plugins) {
      if ("problem" in report) throw new Error(report.problem);
      if ("hasSidechain" in report) this.hasSidechain = true;
      if ("latencySeconds" in report) this.latencySeconds = report.latencySeconds;
    }
    return reply;
  }
}

export async function withPluginWorkbench<Result>(
  opened: PluginToOpen,
  use: (workbench: PluginWorkbench) => Promise<Result>,
): Promise<Result> {
  const host = window.composer.nativeEngine;
  const engineId = await host.startOffline();
  try {
    const workbench = new PluginWorkbench(host, engineId, opened);
    await workbench.load();
    return await use(workbench);
  } finally {
    void host.stopOffline(engineId);
  }
}

/** The knobs of a plugin of the song that a curve could move. */
export async function listPluginKnobs(plugin: InstalledPlugin, sound: PluginSound): Promise<PluginKnob[]> {
  const unheard = { pitch: 60, isListening: false, tempo: 120 };
  const controls = await withPluginWorkbench({ plugin, sound, ...unheard }, (workbench) => workbench.controls());
  return controls
    .filter(({ id }) => id !== TRIGGER_ID)
    .map(({ id, name, value }) => ({ id, name: name.slice(0, MAX_KNOB_NAME), value }));
}
