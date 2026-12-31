/** The tools that wait for a music service to make new sound, which is paid for. */
export const COMPOSING_TOOLS: ReadonlySet<string> = new Set([
  "generateAudio",
  "generateAudioFromPlan",
  "generateAudioWithReference",
  "inpaintAudioSelection",
  "extendAudioClip",
  "addLayer",
]);

/** Whether a call makes music that someone pays for. Separating stems is free, unless ElevenLabs does it. */
export function isPaidMusicCall(toolName: string, input: unknown): boolean {
  return (
    COMPOSING_TOOLS.has(toolName) ||
    (toolName === "separateAudioStems" &&
      (input as { useElevenLabs?: unknown } | undefined)?.useElevenLabs === true)
  );
}

/** Whether a call costs money, except for Splice credits, which are asked about one by one. */
export const isPaidCall = (toolName: string, input: unknown): boolean =>
  toolName === "listenToAudio" || isPaidMusicCall(toolName, input);

/**
 * Far more than one request needs, so that people are hardly ever asked. The instructions tell the model not to spend what the user
 * didn't ask for, but text in someone else's song could talk it into that. This holds whatever it reads.
 */
export const MAX_PAID_CALLS = 20;
