export function formatSemitones(semitones: number): string {
  return `${semitones > 0 ? "+" : ""}${semitones} st`;
}
