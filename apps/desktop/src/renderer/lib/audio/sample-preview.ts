import * as Tone from "tone";

/**
 * Independent one-shot audition for library samples (not wired to transport).
 */
class SamplePreviewPlayer {
  private player: Tone.Player | null = null;
  private blobUrl: string | null = null;
  private volumeDb = Tone.gainToDb(0.8);
  private playingId: string | null = null;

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
    await Tone.start();
    this.stop();

    const mime = mimeHint ?? "audio/wav";
    const blob = new Blob([data.slice()], { type: mime });
    const url = URL.createObjectURL(blob);
    this.blobUrl = url;

    const player = new Tone.Player({
      url,
      volume: this.volumeDb,
      onload: () => {
        // no-op; load() below awaits
      },
    }).toDestination();

    try {
      await player.load(url);
    } catch (error) {
      player.dispose();
      URL.revokeObjectURL(url);
      this.blobUrl = null;
      throw error;
    }

    this.player = player;
    this.playingId = entryId;
    player.onstop = () => {
      if (this.player === player) {
        this.cleanupPlayer();
      }
    };
    player.start();
  }

  stop(): void {
    this.cleanupPlayer();
  }

  private cleanupPlayer(): void {
    if (this.player) {
      try {
        this.player.stop();
      } catch {
        // already stopped
      }
      this.player.dispose();
      this.player = null;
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
