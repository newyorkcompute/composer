export class GeneratedAudioPreviewStaleError extends Error {
  constructor(
    message = "The project changed while placing generated audio preview.",
  ) {
    super(message);
    this.name = "GeneratedAudioPreviewStaleError";
  }
}

export function isGeneratedAudioPreviewStaleError(
  error: unknown,
): error is GeneratedAudioPreviewStaleError {
  return error instanceof GeneratedAudioPreviewStaleError;
}

export function assertGeneratedAudioPreviewGenerationFresh(
  generationAtStart: number,
  getProjectGeneration: () => number,
): void {
  if (getProjectGeneration() !== generationAtStart) {
    throw new GeneratedAudioPreviewStaleError();
  }
}
