/** Names a generated clip after what was asked for. */
export function clipNameFromPrompt(prompt: string): string {
  const normalized = prompt.trim().replace(/\s+/g, " ");
  if (normalized.length <= 44) return normalized;
  return `${normalized.slice(0, 43).trimEnd()}…`;
}
