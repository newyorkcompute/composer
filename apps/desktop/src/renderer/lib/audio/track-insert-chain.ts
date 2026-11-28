import * as Tone from "tone";
import {
  cloneTrackInserts,
  trackInsertsGraphSignature,
  trackInsertsParameterSignature,
  type TrackInserts,
} from "@composer/desktop/shared/track-inserts";
import {
  createSidechainDucker,
  type SidechainDucker,
} from "./sidechain-ducker";

export type TrackInsertEffectSlot = "eq" | "compressor" | "reverb";

export type TrackInsertChainWarning = {
  slot: TrackInsertEffectSlot;
  message: string;
};

export type TrackInsertEffectNodes = {
  eq: Tone.EQ3 | null;
  compressor: Tone.Compressor | null;
  /** Present when compressor is active with an external sidechain key. */
  sidechainDucker: SidechainDucker | null;
  reverb: Tone.Reverb | null;
};

export type TrackInsertChain = {
  /** Stable caller-owned input anchor; sources connect here. */
  input: Tone.Gain;
  /** Chain output; caller connects to panner/volume. Preserved across topology rebuilds. */
  output: Tone.Gain;
  nodes: TrackInsertEffectNodes;
  graphSignature: string;
  paramsSignature: string;
  /** Monotonic token bumped on topology rebuild/dispose. */
  generation: number;
  /** Monotonic token bumped on every reverb async write (timing or wet). */
  reverbGeneration: number;
  /** Generation whose ready handler successfully applied {@link desiredReverbWet}. */
  appliedReverbGeneration: number;
  /** Committed target wet; applied after the matching ready succeeds. */
  desiredReverbWet: number;
  /** Latest reverb IR ready promise being awaited, if any. */
  reverbReady: Promise<void> | null;
  /** Slots omitted after constructor or ready failure until retried. */
  degradedSlots: Set<TrackInsertEffectSlot>;
  /** Param signature at last failure; suppresses recreate loops until inputs change. */
  failedAttemptSignatureBySlot: Map<TrackInsertEffectSlot, string>;
  disposed: boolean;
  /** When false, caller must dispose {@link input}. */
  ownsInput: boolean;
  ready: Promise<void>;
  warnings: TrackInsertChainWarning[];
};

/** Key-input gain for an active sidechain ducker, if any. */
export function getTrackInsertSidechainInput(
  chain: TrackInsertChain,
): Tone.Gain | null {
  return chain.nodes.sidechainDucker?.sidechainInput ?? null;
}

export type TrackInsertChainOptions = {
  /** Reuse an existing input node when rebuilding topology. */
  existingInput?: Tone.Gain;
  /** Per-chain warning callback; callers can dedupe by track and slot. */
  onInsertWarning?: (warning: TrackInsertChainWarning) => void;
  /** @deprecated Use {@link onInsertWarning}. */
  onReverbWarning?: (message: string) => void;
  /** Called when a degraded slot recovers successfully. */
  onInsertRecovered?: (slot: TrackInsertEffectSlot) => void;
};

const INSERT_WARNING_CLASSES = new Set<string>();

/** Reset bounded warning state (tests). */
export function resetTrackInsertChainWarningsForTests(): void {
  INSERT_WARNING_CLASSES.clear();
}

/**
 * Tail seconds after project end for enabled reverb with wet > 0.
 * Tone.Reverb IR length matches preDelay + decay (no extra safety multiplier).
 */
export function computeReverbTailExtensionSeconds(inserts: TrackInserts): number {
  const { reverb } = inserts;
  if (reverb.bypass || reverb.wet <= 0) return 0;
  return reverb.preDelaySeconds + reverb.decaySeconds;
}

export function computeMaxReverbTailExtensionSeconds(
  insertsList: readonly TrackInserts[],
): number {
  let max = 0;
  for (const inserts of insertsList) {
    max = Math.max(max, computeReverbTailExtensionSeconds(inserts));
  }
  return max;
}

function isSlotActive(inserts: TrackInserts, slot: keyof TrackInsertEffectNodes): boolean {
  return !inserts[slot].bypass;
}

function warningClass(warning: TrackInsertChainWarning): string {
  return `${warning.slot}:${warning.message}`;
}

function emitInsertWarning(
  chain: TrackInsertChain,
  warning: TrackInsertChainWarning,
  options: TrackInsertChainOptions,
): void {
  const classKey = warningClass(warning);
  if (chain.warnings.some((existing) => warningClass(existing) === classKey)) return;

  chain.warnings.push({ ...warning });
  options.onInsertWarning?.(warning);

  // Deprecated global callback only; per-track handlers always receive onInsertWarning above.
  if (!INSERT_WARNING_CLASSES.has(classKey)) {
    INSERT_WARNING_CLASSES.add(classKey);
    options.onReverbWarning?.(warning.message);
  }
}

function slotAttemptSignature(inserts: TrackInserts, slot: TrackInsertEffectSlot): string {
  return `${trackInsertsGraphSignature(inserts)};${trackInsertsParameterSignature(inserts)};${slot}`;
}

function shouldSkipDegradedSlot(
  chain: TrackInsertChain,
  inserts: TrackInserts,
  slot: TrackInsertEffectSlot,
): boolean {
  if (!chain.degradedSlots.has(slot)) return false;
  return chain.failedAttemptSignatureBySlot.get(slot) === slotAttemptSignature(inserts, slot);
}

function markSlotDegraded(
  chain: TrackInsertChain,
  inserts: TrackInserts,
  slot: TrackInsertEffectSlot,
  warning: TrackInsertChainWarning,
  options: TrackInsertChainOptions,
): void {
  chain.degradedSlots.add(slot);
  chain.failedAttemptSignatureBySlot.set(slot, slotAttemptSignature(inserts, slot));
  emitInsertWarning(chain, warning, options);
}

function clearSlotDegraded(
  chain: TrackInsertChain,
  slot: TrackInsertEffectSlot,
  options: TrackInsertChainOptions,
): void {
  if (!chain.degradedSlots.delete(slot)) return;
  chain.failedAttemptSignatureBySlot.delete(slot);
  options.onInsertRecovered?.(slot);
}

function createEffectNodes(
  inserts: TrackInserts,
  chain: TrackInsertChain,
  options: TrackInsertChainOptions,
): TrackInsertEffectNodes {
  const nodes: TrackInsertEffectNodes = {
    eq: null,
    compressor: null,
    sidechainDucker: null,
    reverb: null,
  };

  if (isSlotActive(inserts, "eq") && !shouldSkipDegradedSlot(chain, inserts, "eq")) {
    try {
      nodes.eq = new Tone.EQ3({
        low: inserts.eq.lowDb,
        mid: inserts.eq.midDb,
        high: inserts.eq.highDb,
      });
      clearSlotDegraded(chain, "eq", options);
    } catch {
      markSlotDegraded(
        chain,
        inserts,
        "eq",
        { slot: "eq", message: "EQ failed to initialize; slot bypassed." },
        options,
      );
    }
  }

  if (isSlotActive(inserts, "compressor") && !shouldSkipDegradedSlot(chain, inserts, "compressor")) {
    try {
      if (inserts.compressor.sidechainSourceTrackId) {
        nodes.sidechainDucker = createSidechainDucker(inserts.compressor);
      } else {
        nodes.compressor = new Tone.Compressor({
          threshold: inserts.compressor.thresholdDb,
          ratio: inserts.compressor.ratio,
          attack: inserts.compressor.attackSeconds,
          release: inserts.compressor.releaseSeconds,
          knee: inserts.compressor.kneeDb,
        });
      }
      clearSlotDegraded(chain, "compressor", options);
    } catch {
      markSlotDegraded(
        chain,
        inserts,
        "compressor",
        { slot: "compressor", message: "Compressor failed to initialize; slot bypassed." },
        options,
      );
    }
  }

  if (isSlotActive(inserts, "reverb") && !shouldSkipDegradedSlot(chain, inserts, "reverb")) {
    try {
      nodes.reverb = new Tone.Reverb({
        decay: inserts.reverb.decaySeconds,
        preDelay: inserts.reverb.preDelaySeconds,
        wet: 0,
      });
      chain.desiredReverbWet = inserts.reverb.wet;
      clearSlotDegraded(chain, "reverb", options);
    } catch {
      markSlotDegraded(
        chain,
        inserts,
        "reverb",
        { slot: "reverb", message: "Reverb failed to initialize; slot bypassed." },
        options,
      );
    }
  }

  return nodes;
}

/** Connect nodes sequentially: input → enabled effects → output (Tone.connect returns source). */
export function wireChain(
  input: Tone.Gain,
  output: Tone.Gain,
  nodes: TrackInsertEffectNodes,
): void {
  let current: Tone.ToneAudioNode = input;
  if (nodes.eq) {
    current.connect(nodes.eq);
    current = nodes.eq;
  }
  if (nodes.sidechainDucker) {
    current.connect(nodes.sidechainDucker.input);
    current = nodes.sidechainDucker.output;
  } else if (nodes.compressor) {
    current.connect(nodes.compressor);
    current = nodes.compressor;
  }
  if (nodes.reverb) {
    current.connect(nodes.reverb);
    current = nodes.reverb;
  }
  current.connect(output);
}

function disconnectInternalWiring(input: Tone.Gain, nodes: TrackInsertEffectNodes): void {
  try {
    input.disconnect();
  } catch {
    // Already disconnected.
  }
  nodes.eq?.disconnect();
  nodes.compressor?.disconnect();
  try {
    nodes.sidechainDucker?.input.disconnect();
    nodes.sidechainDucker?.output.disconnect();
  } catch {
    // Already disconnected.
  }
  nodes.reverb?.disconnect();
}

function disposeEffectNodes(nodes: TrackInsertEffectNodes): void {
  nodes.eq?.dispose();
  nodes.compressor?.dispose();
  nodes.sidechainDucker?.dispose();
  nodes.reverb?.dispose();
  nodes.eq = null;
  nodes.compressor = null;
  nodes.sidechainDucker = null;
  nodes.reverb = null;
}

function removeReverbNodeAndRewire(chain: TrackInsertChain): void {
  const reverb = chain.nodes.reverb;
  if (!reverb) return;
  try {
    reverb.disconnect();
    reverb.dispose();
  } catch {
    // Node may already be torn down.
  }
  chain.nodes.reverb = null;
  disconnectInternalWiring(chain.input, chain.nodes);
  wireChain(chain.input, chain.output, chain.nodes);
  chain.reverbReady = null;
}

function applyReverbWetIfCurrent(chain: TrackInsertChain, token: number): boolean {
  const reverb = chain.nodes.reverb;
  if (!reverb || chain.disposed || chain.reverbGeneration !== token) return false;
  reverb.wet.value = chain.desiredReverbWet;
  chain.appliedReverbGeneration = token;
  return true;
}

async function awaitReverbReady(
  chain: TrackInsertChain,
  reverbToken: number,
  topologyGeneration: number,
  inserts: TrackInserts,
  options: TrackInsertChainOptions,
): Promise<void> {
  const reverb = chain.nodes.reverb;
  const ready = chain.reverbReady;
  if (!reverb || !ready || chain.disposed) return;

  try {
    await ready;
  } catch {
    if (
      chain.disposed ||
      chain.reverbGeneration !== reverbToken ||
      chain.generation !== topologyGeneration
    ) {
      return;
    }
    markSlotDegraded(
      chain,
      inserts,
      "reverb",
      { slot: "reverb", message: "Reverb impulse failed to generate; slot bypassed." },
      options,
    );
    removeReverbNodeAndRewire(chain);
    return;
  }

  if (
    chain.disposed ||
    chain.reverbGeneration !== reverbToken ||
    chain.generation !== topologyGeneration
  ) {
    return;
  }

  if (applyReverbWetIfCurrent(chain, reverbToken)) {
    clearSlotDegraded(chain, "reverb", options);
  }
}

function beginReverbAsyncWork(chain: TrackInsertChain): number {
  chain.reverbGeneration += 1;
  return chain.reverbGeneration;
}

function scheduleReverbReady(
  chain: TrackInsertChain,
  topologyGeneration: number,
  inserts: TrackInserts,
  options: TrackInsertChainOptions,
): Promise<void> {
  const reverb = chain.nodes.reverb;
  if (!reverb || chain.disposed) return Promise.resolve();

  const token = beginReverbAsyncWork(chain);
  chain.reverbReady = reverb.ready;
  return awaitReverbReady(chain, token, topologyGeneration, inserts, options);
}

function needsDegradedSlotRetry(
  chain: TrackInsertChain,
  inserts: TrackInserts,
): boolean {
  for (const slot of ["eq", "compressor", "reverb"] as const) {
    if (!isSlotActive(inserts, slot)) continue;
    if (!chain.degradedSlots.has(slot)) continue;
    if (shouldSkipDegradedSlot(chain, inserts, slot)) continue;
    return true;
  }
  return false;
}

function applyEqParams(eq: Tone.EQ3, inserts: TrackInserts): void {
  eq.low.value = inserts.eq.lowDb;
  eq.mid.value = inserts.eq.midDb;
  eq.high.value = inserts.eq.highDb;
}

function applyCompressorParams(compressor: Tone.Compressor, inserts: TrackInserts): void {
  compressor.threshold.value = inserts.compressor.thresholdDb;
  compressor.ratio.value = inserts.compressor.ratio;
  compressor.attack.value = inserts.compressor.attackSeconds;
  compressor.release.value = inserts.compressor.releaseSeconds;
  compressor.knee.value = inserts.compressor.kneeDb;
}

type ReverbParamUpdate =
  | { kind: "none" }
  | { kind: "timing" }
  | { kind: "wet-only" };

function classifyReverbParamUpdate(
  chain: TrackInsertChain,
  inserts: TrackInserts,
): ReverbParamUpdate {
  if (!chain.nodes.reverb) return { kind: "none" };

  const timingChanged =
    chain.nodes.reverb.decay !== inserts.reverb.decaySeconds ||
    chain.nodes.reverb.preDelay !== inserts.reverb.preDelaySeconds;
  const wetChanged = chain.desiredReverbWet !== inserts.reverb.wet;

  if (timingChanged) return { kind: "timing" };
  if (wetChanged) return { kind: "wet-only" };
  return { kind: "none" };
}

function applyReverbTimingChange(
  chain: TrackInsertChain,
  inserts: TrackInserts,
): void {
  const reverb = chain.nodes.reverb;
  if (!reverb) return;

  if (reverb.decay !== inserts.reverb.decaySeconds) {
    reverb.decay = inserts.reverb.decaySeconds;
  }
  if (reverb.preDelay !== inserts.reverb.preDelaySeconds) {
    reverb.preDelay = inserts.reverb.preDelaySeconds;
  }
  chain.desiredReverbWet = inserts.reverb.wet;
  reverb.wet.value = 0;
}

function applyReverbWetOnly(
  chain: TrackInsertChain,
  inserts: TrackInserts,
  topologyGeneration: number,
  options: TrackInsertChainOptions,
): Promise<void> {
  chain.desiredReverbWet = inserts.reverb.wet;
  const token = beginReverbAsyncWork(chain);

  if (chain.reverbReady) {
    return awaitReverbReady(chain, token, topologyGeneration, inserts, options);
  }

  applyReverbWetIfCurrent(chain, token);
  return Promise.resolve();
}

function createEmptyChain(
  input: Tone.Gain,
  output: Tone.Gain,
  inserts: TrackInserts,
  ownsInput: boolean,
): TrackInsertChain {
  return {
    input,
    output,
    nodes: { eq: null, compressor: null, sidechainDucker: null, reverb: null },
    graphSignature: trackInsertsGraphSignature(inserts),
    paramsSignature: trackInsertsParameterSignature(inserts),
    generation: 1,
    reverbGeneration: 0,
    appliedReverbGeneration: 0,
    desiredReverbWet: inserts.reverb.wet,
    reverbReady: null,
    degradedSlots: new Set(),
    failedAttemptSignatureBySlot: new Map(),
    disposed: false,
    ownsInput,
    ready: Promise.resolve(),
    warnings: [],
  };
}

/** Create a fresh insert chain. All-bypassed graphs are input→output unity with no effect nodes. */
export function createTrackInsertChain(
  inserts: TrackInserts,
  options: TrackInsertChainOptions = {},
): TrackInsertChain {
  const ownsInput = options.existingInput === undefined;
  const input = options.existingInput ?? new Tone.Gain(1);
  const output = new Tone.Gain(1);

  const chain = createEmptyChain(input, output, inserts, ownsInput);
  chain.nodes = createEffectNodes(inserts, chain, options);
  wireChain(input, output, chain.nodes);
  chain.ready = scheduleReverbReady(chain, chain.generation, inserts, options);
  return chain;
}

function rebuildTopology(
  chain: TrackInsertChain,
  inserts: TrackInserts,
  options: TrackInsertChainOptions,
): void {
  disconnectInternalWiring(chain.input, chain.nodes);
  disposeEffectNodes(chain.nodes);
  chain.reverbReady = null;

  chain.generation += 1;
  const topologyGeneration = chain.generation;

  for (const slot of ["eq", "compressor", "reverb"] as const) {
    if (isSlotActive(inserts, slot)) {
      chain.failedAttemptSignatureBySlot.delete(slot);
    }
  }

  chain.nodes = createEffectNodes(inserts, chain, options);
  wireChain(chain.input, chain.output, chain.nodes);
  chain.graphSignature = trackInsertsGraphSignature(inserts);
  chain.paramsSignature = trackInsertsParameterSignature(inserts);
  chain.ready = scheduleReverbReady(chain, topologyGeneration, inserts, options);
}

function updateParamsInPlace(
  chain: TrackInsertChain,
  inserts: TrackInserts,
  topologyGeneration: number,
  options: TrackInsertChainOptions,
): Promise<void> {
  if (chain.nodes.eq) applyEqParams(chain.nodes.eq, inserts);
  if (chain.nodes.compressor) applyCompressorParams(chain.nodes.compressor, inserts);
  if (chain.nodes.sidechainDucker) {
    chain.nodes.sidechainDucker.syncParams(inserts.compressor);
  }

  chain.paramsSignature = trackInsertsParameterSignature(inserts);

  const reverbUpdate = classifyReverbParamUpdate(chain, inserts);
  if (reverbUpdate.kind === "none" || !chain.nodes.reverb) {
    return Promise.resolve();
  }

  if (reverbUpdate.kind === "timing") {
    applyReverbTimingChange(chain, inserts);
    chain.ready = scheduleReverbReady(chain, topologyGeneration, inserts, options);
    return chain.ready;
  }

  chain.ready = applyReverbWetOnly(chain, inserts, topologyGeneration, options);
  return chain.ready;
}

/**
 * Sync chain to committed insert state. Rebuilds on bypass/topology change; updates params in place otherwise.
 * Returns a promise that resolves when reverb IR regeneration (if any) completes.
 */
export function syncTrackInsertChain(
  chain: TrackInsertChain,
  inserts: TrackInserts,
  options: TrackInsertChainOptions = {},
): Promise<void> {
  if (chain.disposed) return Promise.resolve();

  const nextGraph = trackInsertsGraphSignature(inserts);
  if (nextGraph !== chain.graphSignature) {
    rebuildTopology(chain, inserts, options);
    return chain.ready;
  }

  if (trackInsertsParameterSignature(inserts) === chain.paramsSignature) {
    return Promise.resolve();
  }

  if (needsDegradedSlotRetry(chain, inserts)) {
    rebuildTopology(chain, inserts, options);
    return chain.ready;
  }

  const topologyGeneration = chain.generation;
  return updateParamsInPlace(chain, inserts, topologyGeneration, options);
}

export function disposeTrackInsertChain(chain: TrackInsertChain): void {
  if (chain.disposed) return;
  chain.disposed = true;
  chain.generation += 1;
  chain.reverbGeneration += 1;
  chain.reverbReady = null;
  disconnectInternalWiring(chain.input, chain.nodes);
  disposeEffectNodes(chain.nodes);
  try {
    chain.output.disconnect();
  } catch {
    // Already disconnected.
  }
  chain.output.dispose();
  if (chain.ownsInput) {
    chain.input.dispose();
  }
}

/** Deep-clone inserts for offline bounce channel snapshots. */
export function cloneInsertsForBounce(inserts: TrackInserts): TrackInserts {
  return cloneTrackInserts(inserts);
}
