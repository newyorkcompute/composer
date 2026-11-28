import * as Tone from "tone";
import type { PluginEngineId } from "@composer/desktop/shared/plugins";

export type EffectEngineNode = Tone.ToneAudioNode & {
  wet?: Tone.Signal<"normalRange"> | { value: number };
  dispose: () => void;
};

export type EffectEngineHandle = {
  engine: PluginEngineId;
  node: EffectEngineNode;
  applyParams: (params: Readonly<Record<string, number>>) => void;
};

function setWet(node: EffectEngineNode, wet: number | undefined): void {
  if (wet === undefined || !Number.isFinite(wet) || !node.wet) return;
  if ("value" in node.wet) {
    node.wet.value = wet;
  }
}

/** Construct a Tone effect node for a known engine id. */
export function createEffectEngine(engine: PluginEngineId): EffectEngineHandle | null {
  switch (engine) {
    case "composer.engine.delay": {
      const node = new Tone.FeedbackDelay({
        delayTime: 0.25,
        feedback: 0.35,
        wet: 0.35,
      });
      return {
        engine,
        node,
        applyParams: (params) => {
          if (typeof params.delayTime === "number") {
            node.delayTime.value = params.delayTime;
          }
          if (typeof params.feedback === "number") {
            node.feedback.value = params.feedback;
          }
          setWet(node, params.wet);
        },
      };
    }
    case "composer.engine.chorus": {
      const node = new Tone.Chorus({
        frequency: 1.5,
        delayTime: 4,
        depth: 0.6,
        wet: 0.5,
      }).start();
      return {
        engine,
        node,
        applyParams: (params) => {
          if (typeof params.frequency === "number") {
            node.frequency.value = params.frequency;
          }
          if (typeof params.delayTime === "number") {
            node.delayTime = params.delayTime;
          }
          if (typeof params.depth === "number") {
            node.depth = params.depth;
          }
          setWet(node, params.wet);
        },
      };
    }
    case "composer.engine.distortion": {
      const node = new Tone.Distortion({
        distortion: 0.4,
        wet: 1,
      });
      return {
        engine,
        node,
        applyParams: (params) => {
          if (typeof params.distortion === "number") {
            node.distortion = params.distortion;
          }
          setWet(node, params.wet);
        },
      };
    }
    case "composer.engine.phaser": {
      const node = new Tone.Phaser({
        frequency: 0.5,
        octaves: 3,
        baseFrequency: 350,
        wet: 0.5,
      });
      return {
        engine,
        node,
        applyParams: (params) => {
          if (typeof params.frequency === "number") {
            node.frequency.value = params.frequency;
          }
          if (typeof params.octaves === "number") {
            node.octaves = params.octaves;
          }
          if (typeof params.baseFrequency === "number") {
            node.baseFrequency = params.baseFrequency;
          }
          setWet(node, params.wet);
        },
      };
    }
    case "composer.engine.autoFilter": {
      const node = new Tone.AutoFilter({
        frequency: 1,
        baseFrequency: 200,
        octaves: 2.6,
        wet: 1,
      }).start();
      return {
        engine,
        node,
        applyParams: (params) => {
          if (typeof params.frequency === "number") {
            node.frequency.value = params.frequency;
          }
          if (typeof params.baseFrequency === "number") {
            node.baseFrequency = params.baseFrequency;
          }
          if (typeof params.octaves === "number") {
            node.octaves = params.octaves;
          }
          setWet(node, params.wet);
        },
      };
    }
    case "composer.engine.fmBell":
    case "composer.engine.superSaw":
      return null;
    default: {
      const _exhaustive: never = engine;
      return _exhaustive;
    }
  }
}
