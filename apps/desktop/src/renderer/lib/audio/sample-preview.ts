import * as Tone from "tone";

/**
 * Independent one-shot audition for library samples (not wired to transport).
 */
class SamplePreviewPlayer {
  private player: Tone.Player | null = null;
  private blobUrl: string | null = null;
  private volumeDb = Tone.gainToDb(0.8);
  private playingId: string | null = null;
  private requestId = 0;

  get activeEntryId(): string | null {
    return this.playingId;
  }

  setVolume(linear01: number): void {
    const clamped = Math.min(1, Math.max(0, linear01));
    this.volumeDb = Tone.gainToDb(Math.max(0.0001, clamped));
    if (this.player) {
      this.player.volume.value = this.volumeDb;
    }
  }

  async play(entryId: string, data: Uint8Array, mimeHint?: string): Promise<void> {
    const requestId = this.requestId + 1;
    this.requestId = requestId;
    await Tone.start();
    if (requestId !== this.requestId) return;
    this.disposeActivePlayer(true);

    const mime = mimeHint ?? "audio/wav";
    const blob = new Blob([data.slice()], { type: mime });
    const url = URL.createObjectURL(blob);

    const player = new Tone.Player({ volume: this.volumeDb }).toDestination();

    try {
      await player.load(url);
    } catch (error) {
      player.dispose();
      URL.revokeObjectURL(url);
      if (requestId !== this.requestId) return;
      throw error;
    }

    if (requestId !== this.requestId) {
      player.dispose();
      URL.revokeObjectURL(url);
      return;
    }

    this.player = player;
    this.blobUrl = url;
    this.playingId = entryId;
    player.onstop = () => {
      if (this.player === player) {
        this.disposeActivePlayer(false);
      }
    };
    player.start();
  }

  stop(): void {
    this.requestId += 1;
    this.disposeActivePlayer(true);
  }

  private disposeActivePlayer(stopFirst: boolean): void {
    if (this.player) {
      const player = this.player;
      this.player = null;
      player.onstop = () => {};
      if (stopFirst) {
        try {
          player.stop();
        } catch {
          // already stopped
        }
      }
      player.dispose();
    }
    if (this.blobUrl) {
      URL.revokeObjectURL(this.blobUrl);
      this.blobUrl = null;
    }
    this.playingId = null;
  }
}

export const samplePreviewPlayer = new SamplePreviewPlayer();

export function mimeTypeForAudioExtension(extension: string): string {
  switch (extension.toLowerCase()) {
    case "mp3":
      return "audio/mpeg";
    case "wav":
      return "audio/wav";
    case "ogg":
      return "audio/ogg";
    case "flac":
      return "audio/flac";
    case "m4a":
      return "audio/mp4";
    case "aif":
    case "aiff":
      return "audio/aiff";
    default:
      return "application/octet-stream";
  }
}
