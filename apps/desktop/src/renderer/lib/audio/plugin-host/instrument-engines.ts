import * as Tone from "tone";
import type { PluginEngineId } from "@composer/desktop/shared/plugins";

export type InstrumentEngineHandle = {
  engine: PluginEngineId;
  /** Node that accepts noteOn/noteOff (PolySynth). */
  synth: Tone.PolySynth;
  /** Audible output (synth or post-filter). */
  output: Tone.ToneAudioNode;
  applyParams: (params: Readonly<Record<string, number>>) => void;
  dispose: () => void;
};

/** Construct a polyphonic instrument for a known engine id. */
export function createInstrumentEngine(
  engine: PluginEngineId,
): InstrumentEngineHandle | null {
  switch (engine) {
    case "composer.engine.fmBell": {
      const synth = new Tone.PolySynth(Tone.FMSynth, {
        harmonicity: 3.2,
        modulationIndex: 12,
        envelope: {
          attack: 0.01,
          decay: 0.2,
          sustain: 0.2,
          release: 1.2,
        },
        modulationEnvelope: {
          attack: 0.01,
          decay: 0.3,
          sustain: 0.1,
          release: 0.8,
        },
      });
      return {
        engine,
        synth,
        output: synth,
        applyParams: (params) => {
          const patch: Record<string, unknown> = {};
          if (typeof params.harmonicity === "number") {
            patch.harmonicity = params.harmonicity;
          }
          if (typeof params.modulationIndex === "number") {
            patch.modulationIndex = params.modulationIndex;
          }
          if (typeof params.attack === "number" || typeof params.release === "number") {
            patch.envelope = {
              ...(typeof params.attack === "number" ? { attack: params.attack } : {}),
              ...(typeof params.release === "number" ? { release: params.release } : {}),
            };
          }
          if (Object.keys(patch).length > 0) {
            synth.set(patch);
          }
        },
        dispose: () => {
          synth.dispose();
        },
      };
    }
    case "composer.engine.superSaw": {
      const synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: "fatsawtooth", count: 5, spread: 18 },
        envelope: {
          attack: 0.08,
          decay: 0.2,
          sustain: 0.55,
          release: 0.6,
        },
      });
      const filter = new Tone.Filter({
        type: "lowpass",
        frequency: 2200,
        Q: 0.8,
      });
      synth.connect(filter);
      return {
        engine,
        synth,
        output: filter,
        applyParams: (params) => {
          if (typeof params.detune === "number") {
            synth.set({
              oscillator: { type: "fatsawtooth", count: 5, spread: params.detune },
            });
          }
          if (typeof params.attack === "number" || typeof params.release === "number") {
            synth.set({
              envelope: {
                ...(typeof params.attack === "number" ? { attack: params.attack } : {}),
                ...(typeof params.release === "number" ? { release: params.release } : {}),
              },
            });
          }
          if (typeof params.filterFreq === "number") {
            filter.frequency.value = params.filterFreq;
          }
        },
        dispose: () => {
          synth.dispose();
          filter.dispose();
        },
      };
    }
    case "composer.engine.delay":
    case "composer.engine.chorus":
    case "composer.engine.distortion":
    case "composer.engine.phaser":
    case "composer.engine.autoFilter":
      return null;
    default: {
      const _exhaustive: never = engine;
      return _exhaustive;
    }
  }
}
