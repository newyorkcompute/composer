import { ALL_FORMATS, FilePathSource, Input } from "mediabunny";

/** How long an audio file plays, or null when it can't be read. It reads as little of the file as it can. */
export async function readAudioDurationMs(audioPath: string): Promise<number | null> {
  const input = new Input({
    formats: ALL_FORMATS,
    source: new FilePathSource(audioPath, { handleUnhandledError: () => undefined }),
  });
  try {
    const seconds = await input.computeDuration();
    return seconds > 0 ? Math.round(seconds * 1000) : null;
  } catch {
    return null;
  } finally {
    input.dispose();
  }
}
