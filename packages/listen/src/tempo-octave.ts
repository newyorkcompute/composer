/** Relative tolerance when comparing estimated BPM to project tempo within octaves. */
const BPM_OCTAVE_MATCH_TOLERANCE = 0.03;

/**
 * Returns true when estimated BPM matches project tempo within an octave,
 * using relative tolerance after normalizing to the nearest octave ratio.
 */
export function bpmMatchesWithinOctave(
  estimatedBpm: number,
  projectTempoBpm: number,
  tolerance = BPM_OCTAVE_MATCH_TOLERANCE,
): boolean {
  if (
    !Number.isFinite(estimatedBpm) ||
    !Number.isFinite(projectTempoBpm) ||
    estimatedBpm <= 0 ||
    projectTempoBpm <= 0
  ) {
    return false;
  }

  const log2Ratio = Math.log2(estimatedBpm / projectTempoBpm);
  const octaveOffset = Math.round(log2Ratio);
  const normalized = estimatedBpm / (projectTempoBpm * 2 ** octaveOffset);
  return Math.abs(normalized - 1) <= tolerance;
}
