import * as Tone from "tone";

export interface SamplePreviewSnapshot {
  entryId: string | null;
  playing: boolean;
  currentTime: number;
  duration: number;
}

const END_TOLERANCE_SECONDS = 0.05;

const EMPTY_PREVIEW: SamplePreviewSnapshot = {
  entryId: null,
  playing: false,
  currentTime: 0,
  duration: 0,
};

/**
 * Independent audition for library samples. Playback stays off the arrangement
 * transport so previewing a file does not move the project playhead.
 */
class SamplePreviewPlayer {
  private player: Tone.Player | null = null;
  private blobUrl: string | null = null;
  private volumeDb = Tone.gainToDb(0.8);
  private playingId: string | null = null;
  private requestId = 0;
  private playing = false;
  private offset = 0;
  private startedAt: number | null = null;
  private listeners = new Set<(snapshot: SamplePreviewSnapshot) => void>();
  private raf = 0;

  /** Loaded sample, including while paused. Null after `stop`. */
  get activeEntryId(): string | null {
    return this.playingId;
  }

  get snapshot(): SamplePreviewSnapshot {
    if (!this.playingId) return EMPTY_PREVIEW;
    const duration = this.duration();
    return {
      entryId: this.playingId,
      playing: this.playing,
      currentTime: Math.min(this.currentTime(), duration || this.currentTime()),
      duration,
    };
  }

  subscribe(listener: (snapshot: SamplePreviewSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    this.startTicking();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.stopTicking();
    };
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
    this.offset = 0;
    player.onstop = () => {
      // Tone reports a stop up to 0.1 s late, when the sample may be playing again.
      const isAtEnd = this.currentTime() >= this.duration() - END_TOLERANCE_SECONDS;
      if (this.player !== player || !this.playing || !isAtEnd) return;
      this.playing = false;
      this.startedAt = null;
      this.offset = this.duration();
      this.emit();
    };
    this.startedAt = Tone.now();
    this.playing = true;
    player.start();
    this.emit();
    this.startTicking();
  }

  pause(): void {
    if (!this.player || !this.playing) return;
    this.offset = this.currentTime();
    this.playing = false;
    this.startedAt = null;
    try {
      this.player.stop();
    } catch {
      // already stopped
    }
    this.emit();
  }

  resume(): void {
    if (!this.player || this.playing || !this.playingId) return;
    const duration = this.duration();
    if (duration > 0 && this.offset >= duration - 0.01) this.offset = 0;
    this.startedAt = Tone.now();
    this.playing = true;
    this.player.start(Tone.now(), this.offset);
    this.emit();
    this.startTicking();
  }

  seek(seconds: number): void {
    if (!this.player || !this.playingId) return;
    const duration = this.duration();
    const next = Math.min(Math.max(0, seconds), duration > 0 ? duration : 0);
    this.offset = next;
    if (this.playing) {
      this.startedAt = Tone.now();
      try {
        this.player.stop();
      } catch {
        // already stopped
      }
      this.player.start(Tone.now(), next);
    }
    this.emit();
  }

  stop(): void {
    this.requestId += 1;
    this.disposeActivePlayer(true);
  }

  private duration(): number {
    const duration = this.player?.buffer.duration ?? 0;
    return Number.isFinite(duration) ? duration : 0;
  }

  private currentTime(): number {
    if (!this.playing || this.startedAt === null) return this.offset;
    return Math.max(0, this.offset + (Tone.now() - this.startedAt));
  }

  private emit(): void {
    if (this.listeners.size === 0) return;
    const snapshot = this.snapshot;
    for (const listener of this.listeners) listener(snapshot);
  }

  private startTicking(): void {
    if (this.raf !== 0 || !this.playing || this.listeners.size === 0) return;
    if (typeof requestAnimationFrame !== "function") return;
    const tick = () => {
      this.emit();
      if (this.playing && this.listeners.size > 0) {
        this.raf = requestAnimationFrame(tick);
      } else {
        this.raf = 0;
      }
    };
    this.raf = requestAnimationFrame(tick);
  }

  private stopTicking(): void {
    if (this.raf === 0 || typeof cancelAnimationFrame !== "function") return;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private disposeActivePlayer(stopFirst: boolean): void {
    this.playing = false;
    this.startedAt = null;
    this.offset = 0;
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
    this.emit();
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
