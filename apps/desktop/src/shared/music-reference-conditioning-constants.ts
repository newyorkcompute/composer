import { MIN_AUDIO_REFERENCE_RANGE_MS } from "./music-inpaint-constants";

/** Maximum conditioning reference span (ms). */
export const MAX_CONDITIONING_REFERENCE_RANGE_MS = 30_000;

/** Minimum conditioning reference span (ms). */
export const MIN_CONDITIONING_REFERENCE_RANGE_MS = MIN_AUDIO_REFERENCE_RANGE_MS;

/** Minimum generated output duration for reference-conditioned compose (ms). */
export const MIN_REFERENCE_CONDITIONING_OUTPUT_MS = 3_000;

/** Maximum generated output duration for a single reference-conditioned chunk (ms). */
export const MAX_REFERENCE_CONDITIONING_OUTPUT_MS = 120_000;
