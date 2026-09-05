export class MusicCancelledError extends Error {
  constructor(message = "Music generation was cancelled.") {
    super(message);
    this.name = "MusicCancelledError";
  }
}

export function isMusicCancelledError(error: unknown): boolean {
  if (error instanceof MusicCancelledError) {
    return true;
  }
  if (error instanceof Error) {
    if (error.name === "MusicCancelledError") {
      return true;
    }
    return error.message.includes("Music generation was cancelled");
  }
  return false;
}
