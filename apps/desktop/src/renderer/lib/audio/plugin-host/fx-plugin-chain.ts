import * as Tone from "tone";
import {
  fxRackGraphSignature,
  fxRackParameterSignature,
  type PluginRackInstance,
} from "@composer/desktop/shared/plugins";
import { createEffectEngine, type EffectEngineHandle } from "./effect-engines";
import { resolvePluginDescriptor } from "./plugin-registry";

export type FxPluginChainWarning = {
  instanceId: string;
  pluginId: string;
  message: string;
};

export type FxPluginChain = {
  input: Tone.Gain;
  output: Tone.Gain;
  handles: Map<string, EffectEngineHandle>;
  graphSignature: string;
  paramsSignature: string;
  generation: number;
  disposed: boolean;
  ownsInput: boolean;
  warnings: FxPluginChainWarning[];
};

export type FxPluginChainOptions = {
  existingInput?: Tone.Gain;
  onPluginWarning?: (warning: FxPluginChainWarning) => void;
};

function emitWarning(
  chain: FxPluginChain,
  warning: FxPluginChainWarning,
  options: FxPluginChainOptions,
): void {
  chain.warnings = [
    ...chain.warnings.filter((entry) => entry.instanceId !== warning.instanceId),
    warning,
  ];
  options.onPluginWarning?.(warning);
}

function disposeHandles(chain: FxPluginChain): void {
  for (const handle of chain.handles.values()) {
    try {
      handle.node.dispose();
    } catch {
      // Best-effort dispose.
    }
  }
  chain.handles.clear();
}

function wireChain(chain: FxPluginChain, rack: readonly PluginRackInstance[]): void {
  chain.input.disconnect();
  for (const handle of chain.handles.values()) {
    try {
      handle.node.disconnect();
    } catch {
      // ignore
    }
  }

  let cursor: Tone.ToneAudioNode = chain.input;
  for (const instance of rack) {
    if (instance.bypass) continue;
    const handle = chain.handles.get(instance.instanceId);
    if (!handle) continue;
    cursor.connect(handle.node);
    cursor = handle.node;
  }
  cursor.connect(chain.output);
}

function buildHandles(
  chain: FxPluginChain,
  rack: readonly PluginRackInstance[],
  options: FxPluginChainOptions,
): void {
  disposeHandles(chain);
  chain.warnings = [];

  for (const instance of rack) {
    if (instance.bypass) continue;
    const descriptor = resolvePluginDescriptor(instance.pluginId);
    if (!descriptor || descriptor.kind !== "effect" || !descriptor.loadable) {
      emitWarning(
        chain,
        {
          instanceId: instance.instanceId,
          pluginId: instance.pluginId,
          message: `Plugin "${instance.pluginId}" is unavailable; slot bypassed.`,
        },
        options,
      );
      continue;
    }
    const handle = createEffectEngine(descriptor.engine);
    if (!handle) {
      emitWarning(
        chain,
        {
          instanceId: instance.instanceId,
          pluginId: instance.pluginId,
          message: `Effect engine for "${descriptor.name}" failed to load; slot bypassed.`,
        },
        options,
      );
      continue;
    }
    try {
      handle.applyParams(instance.params);
      chain.handles.set(instance.instanceId, handle);
    } catch {
      try {
        handle.node.dispose();
      } catch {
        // ignore
      }
      emitWarning(
        chain,
        {
          instanceId: instance.instanceId,
          pluginId: instance.pluginId,
          message: `Plugin "${descriptor.name}" failed to initialize; slot bypassed.`,
        },
        options,
      );
    }
  }
}

export function createFxPluginChain(
  rack: readonly PluginRackInstance[],
  options: FxPluginChainOptions = {},
): FxPluginChain {
  const input = options.existingInput ?? new Tone.Gain(1);
  const output = new Tone.Gain(1);
  const chain: FxPluginChain = {
    input,
    output,
    handles: new Map(),
    graphSignature: fxRackGraphSignature(rack),
    paramsSignature: fxRackParameterSignature(rack),
    generation: 1,
    disposed: false,
    ownsInput: !options.existingInput,
    warnings: [],
  };
  buildHandles(chain, rack, options);
  wireChain(chain, rack);
  return chain;
}

export function syncFxPluginChain(
  chain: FxPluginChain,
  rack: readonly PluginRackInstance[],
  options: FxPluginChainOptions = {},
): void {
  if (chain.disposed) return;
  const nextGraph = fxRackGraphSignature(rack);
  const nextParams = fxRackParameterSignature(rack);
  if (nextGraph !== chain.graphSignature) {
    buildHandles(chain, rack, options);
    wireChain(chain, rack);
    chain.graphSignature = nextGraph;
    chain.paramsSignature = nextParams;
    chain.generation += 1;
    return;
  }
  if (nextParams === chain.paramsSignature) return;
  for (const instance of rack) {
    if (instance.bypass) continue;
    const handle = chain.handles.get(instance.instanceId);
    if (!handle) continue;
    handle.applyParams(instance.params);
  }
  chain.paramsSignature = nextParams;
}

export function disposeFxPluginChain(chain: FxPluginChain): void {
  if (chain.disposed) return;
  chain.disposed = true;
  disposeHandles(chain);
  try {
    chain.input.disconnect();
  } catch {
    // ignore
  }
  try {
    chain.output.disconnect();
  } catch {
    // ignore
  }
  if (chain.ownsInput) {
    try {
      chain.input.dispose();
    } catch {
      // ignore
    }
  }
  try {
    chain.output.dispose();
  } catch {
    // ignore
  }
}
