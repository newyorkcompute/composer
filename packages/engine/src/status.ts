import { z } from "zod";

const NEWLINE = 10;

const positionSchema = z.object({
  /** The playback this is about, or 0 before the first. */
  play: z.number(),
  /** Of the score being heard. */
  revision: z.number(),
  /** False once that playback has reached the end. */
  isPlaying: z.boolean(),
  /** The song frame that playback started from. A new tempo or cycle starts it anew. */
  startFrame: z.number(),
  /** When that frame is heard, in milliseconds since 1970. */
  startsAtMs: z.number(),
});

/** What the engine reports about 60 times a second, as one line of JSON. */
export const engineStatusSchema = z.object({
  position: positionSchema,
  /** Whether it has let go of the output device after a long silence. The next message wakes it. */
  isResting: z.boolean(),
  /**
   * What became of the microphone that `setInput` asked for. It isn't heard if it is missing, or if
   * it is the computer's own and so are the speakers, which would howl.
   */
  input: z.enum(["heard", "missing", "howls"]).optional(),
  levels: z
    .object({
      /** Of the newest score, which may not be heard yet. */
      revision: z.number(),
      /** The loudest sample, left and right, since the last report: tracks, groups, shared effects, then the whole mix. */
      peaks: z.array(z.tuple([z.number(), z.number()])),
    })
    .optional(),
  /** What `readSpectrum` asked for. */
  spectra: z
    .array(
      z.object({
        deviceId: z.number(),
        /**
         * For each frequency from 0 Hz to half the sample rate, a byte with the half decibels below
         * full, as base64. Empty if the song doesn't have that EQ.
         */
        levels: z.string(),
      }),
    )
    .optional(),
});

export type EngineStatus = z.infer<typeof engineStatusSchema>;

const pluginSettingSchema = z.object({
  id: z.number(),
  name: z.string(),
  /** What the plugin says its numbers are in, such as "Hz". Not always right. */
  units: z.string(),
  /** From 0 to 1. */
  value: z.number(),
  /** How the plugin shows that. */
  text: z.string(),
});

/** One of a plugin's knobs, switches or menus. */
export type PluginSetting = z.infer<typeof pluginSettingSchema>;

const knobValuesSchema = z.array(z.object({ id: z.number(), value: z.number() }));

/** Something happened to a plugin, or it was asked about. */
const pluginReportSchema = z.union([
  /** The user has begun to change it. `state` follows once they rest. */
  z.object({ id: z.number(), isChanging: z.literal(true) }),
  /** All its settings, as base64, once they have changed. */
  z.object({
    id: z.number(),
    state: z.string(),
    /** Where the user has turned knobs to, from 0 to 1, the latest first. */
    turned: knobValuesSchema.optional(),
    /** Where all knobs are, if something else has moved them, such as a preset. */
    knobs: knobValuesSchema.optional(),
  }),
  /** How late its sound comes, once that isn't zero, and whenever it changes. */
  z.object({ id: z.number(), latencySeconds: z.number().nonnegative() }),
  /** How long it sounds on once its input has ended, once that isn't zero, and whenever it changes. */
  z.object({ id: z.number(), tailSeconds: z.number().nonnegative() }),
  /** An effect that can listen to another track besides the sound it works on. Said once it has loaded. */
  z.object({ id: z.number(), hasSidechain: z.literal(true) }),
  /** What `listSettings` asked for. */
  z.object({ id: z.number(), settings: z.array(pluginSettingSchema) }),
  /** What `readSettings` asked for: for each setting, its text at each value. */
  z.object({ id: z.number(), texts: z.array(z.array(z.string())) }),
  /** It could not be loaded, or it was, but its window could not be opened. */
  z.object({ id: z.number(), problem: z.string(), isLoaded: z.boolean() }),
]);

export type PluginReport = z.infer<typeof pluginReportSchema>;

/** What `composer-engine --list-plugins` says about a file. */
export const pluginListSchema = z.array(
  z.object({ classId: z.string(), name: z.string(), kind: z.enum(["instrument", "effect"]) }),
);

/** How `composer-engine --list-plugins` ends when the plugin isn't made for this kind of processor. */
export const WRONG_PROCESSOR_EXIT_CODE = 3;

/** Any line the engine writes while it runs live. */
export const engineReportSchema = z.union([
  engineStatusSchema,
  z.object({ plugin: pluginReportSchema }),
]);

/** What an engine that runs offline answers to a message. */
export interface OfflineReply {
  /** What has happened to plugins since the last one. */
  plugins: PluginReport[];
  /** What `render` asked for: a sample of the left side, then one of the right, and so on. */
  samples: Float32Array<ArrayBuffer>;
}

const offlineHeaderSchema = z.object({
  plugins: z.array(pluginReportSchema),
  frames: z.number().int().nonnegative(),
});

/** Puts the answers of an engine that runs offline together again from its output. */
export class OfflineReplyReader {
  private parts: Uint8Array[] = [];
  private length = 0;
  private header: z.infer<typeof offlineHeaderSchema> | null = null;

  /** Takes the next bytes, and returns the answers that they complete. */
  read(bytes: Uint8Array): OfflineReply[] {
    this.parts.push(bytes);
    this.length += bytes.length;
    const replies: OfflineReply[] = [];
    while (true) {
      if (!this.header) {
        const all = this.join();
        const end = all.indexOf(NEWLINE);
        if (end === -1) break;
        this.header = offlineHeaderSchema.parse(JSON.parse(new TextDecoder().decode(all.subarray(0, end))));
        this.keep(all.subarray(end + 1));
      }
      const size = this.header.frames * 2 * Float32Array.BYTES_PER_ELEMENT;
      if (this.length < size) break;
      const all = this.join();
      // A copy, since numbers have to start at a multiple of their size.
      replies.push({ plugins: this.header.plugins, samples: new Float32Array(all.slice(0, size).buffer) });
      this.header = null;
      this.keep(all.subarray(size));
    }
    return replies;
  }

  private join(): Uint8Array<ArrayBuffer> {
    const all = new Uint8Array(this.length);
    let at = 0;
    for (const part of this.parts) {
      all.set(part, at);
      at += part.length;
    }
    return all;
  }

  private keep(rest: Uint8Array): void {
    this.parts = rest.length > 0 ? [rest] : [];
    this.length = rest.length;
  }
}
