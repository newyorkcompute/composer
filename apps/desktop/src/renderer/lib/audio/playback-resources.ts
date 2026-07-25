import * as Tone from "tone";
import type { AudioClip, Track } from "@/lib/project";
import { assetByteCache } from "./asset-byte-cache";
import { assetUrl } from "./asset-url";

type CachedPlayer = {
  player: Tone.Player;
  assetPath: string;
};

type InFlightLoad = {
  promise: Promise<Tone.Player | null>;
  sessionGeneration: number;
};

/**
 * Manages Tone.Player and per-clip gain nodes with session-scoped invalidation.
 * Stale in-flight loads cannot repopulate the cache after project/session changes.
 */
export class PlaybackResourceCache {
  private sessionGeneration = 0;
  private players = new Map<string, CachedPlayer>();
  private clipGains = new Map<string, Tone.Gain>();
  private loadingPlayers = new Map<string, InFlightLoad>();
  /** Track id each clip's player→gain→channel graph is wired to, if connected. */
  private wiredClips = new Map<string, string>();

  beginSession(): number {
    this.sessionGeneration += 1;
    this.loadingPlayers.clear();
    return this.sessionGeneration;
  }

  getSessionGeneration(): number {
    return this.sessionGeneration;
  }

  isCurrentSession(sessionGeneration: number): boolean {
    return sessionGeneration === this.sessionGeneration;
  }

  getClipGain(clipId: string): Tone.Gain {
    const existing = this.clipGains.get(clipId);
    if (existing) return existing;

    const gain = new Tone.Gain(1);
    this.clipGains.set(clipId, gain);
    return gain;
  }

  /**
   * Wire player → clip gain → track channel once per clip/track pair.
   * Subsequent schedule windows only need gain automation updates.
   */
  ensureClipWired(
    clipId: string,
    trackId: string,
    destination: Tone.ToneAudioNode,
  ): void {
    if (this.wiredClips.get(clipId) === trackId) return;

    const cached = this.players.get(clipId);
    if (!cached) return;

    const clipGain = this.getClipGain(clipId);

    if (this.wiredClips.has(clipId)) {
      this.disconnectClipWiring(clipId);
    }

    cached.player.connect(clipGain);
    clipGain.connect(destination);
    this.wiredClips.set(clipId, trackId);
  }

  resetClipGains(now = Tone.now()): void {
    for (const clipGain of this.clipGains.values()) {
      clipGain.gain.cancelScheduledValues(now);
      clipGain.gain.setValueAtTime(1, now);
    }
  }

  getLoadedPlayer(clipId: string): Tone.Player | null {
    const cached = this.players.get(clipId);
    return cached?.player.loaded ? cached.player : null;
  }

  pruneToActiveClips(activeClips: ReadonlyMap<string, string>): void {
    for (const clipId of [...this.players.keys()]) {
      const expectedPath = activeClips.get(clipId);
      const cached = this.players.get(clipId);
      if (!expectedPath || cached?.assetPath !== expectedPath) {
        this.disposePlayer(clipId);
      }
    }

    for (const clipId of [...this.clipGains.keys()]) {
      if (!activeClips.has(clipId)) {
        this.disposeClipGain(clipId);
      }
    }
  }

  stopPlayers(): void {
    for (const { player } of this.players.values()) {
      try {
        player.stop();
      } catch {
        // Player may not have started yet.
      }
    }
    this.disconnectAllClipWiring();
    this.resetClipGains();
  }

  async loadPlayer(
    clip: AudioClip,
    sessionGeneration: number,
  ): Promise<Tone.Player | null> {
    if (!this.isCurrentSession(sessionGeneration)) return null;

    const cached = this.players.get(clip.id);
    if (cached?.player.loaded && cached.assetPath === clip.assetPath) {
      return cached.player;
    }
    if (cached && cached.assetPath !== clip.assetPath) {
      this.disposePlayer(clip.id);
    }

    const inFlight = this.loadingPlayers.get(clip.id);
    if (inFlight) {
      const player = await inFlight.promise;
      if (
        !this.isCurrentSession(sessionGeneration) ||
        inFlight.sessionGeneration !== this.sessionGeneration
      ) {
        return null;
      }
      return player;
    }

    const loadPromise = this.createPlayer(clip, sessionGeneration);
    this.loadingPlayers.set(clip.id, {
      promise: loadPromise,
      sessionGeneration,
    });
    try {
      return await loadPromise;
    } finally {
      const current = this.loadingPlayers.get(clip.id);
      if (current?.promise === loadPromise) {
        this.loadingPlayers.delete(clip.id);
      }
    }
  }

  private async createPlayer(
    clip: AudioClip,
    sessionGeneration: number,
  ): Promise<Tone.Player | null> {
    if (!this.isCurrentSession(sessionGeneration)) return null;

    const existing = this.players.get(clip.id);
    if (
      existing?.player.loaded &&
      existing.assetPath === clip.assetPath
    ) {
      return existing.player;
    }

    try {
      const namespace = assetByteCache.getNamespace();
      let url: string;
      try {
        url = await assetByteCache.getBlobUrl(namespace, clip.assetPath);
      } catch {
        url = assetUrl(clip.assetPath);
      }
      const player = new Tone.Player(url);
      await player.load(url);

      if (!this.isCurrentSession(sessionGeneration)) {
        player.dispose();
        return null;
      }

      this.players.set(clip.id, { player, assetPath: clip.assetPath });
      return player;
    } catch {
      return null;
    }
  }

  private disconnectClipWiring(clipId: string): void {
    const cached = this.players.get(clipId);
    if (cached) {
      try {
        cached.player.disconnect();
      } catch {
        // Player may already be disconnected.
      }
    }

    const clipGain = this.clipGains.get(clipId);
    if (clipGain) {
      try {
        clipGain.disconnect();
      } catch {
        // Gain may already be disconnected.
      }
    }

    this.wiredClips.delete(clipId);
  }

  private disconnectAllClipWiring(): void {
    for (const clipId of [...this.wiredClips.keys()]) {
      this.disconnectClipWiring(clipId);
    }
  }

  private disposePlayer(clipId: string): void {
    this.disconnectClipWiring(clipId);
    this.players.get(clipId)?.player.dispose();
    this.players.delete(clipId);
    this.loadingPlayers.delete(clipId);
  }

  private disposeClipGain(clipId: string): void {
    this.disconnectClipWiring(clipId);
    this.clipGains.get(clipId)?.dispose();
    this.clipGains.delete(clipId);
  }

  disposeAll(): void {
    for (const clipId of [...this.players.keys()]) {
      this.disposePlayer(clipId);
    }
    for (const clipId of [...this.clipGains.keys()]) {
      this.disposeClipGain(clipId);
    }
    this.loadingPlayers.clear();
    this.wiredClips.clear();
  }
}

export function activeAudioClipPaths(tracks: readonly Track[]): Map<string, string> {
  const active = new Map<string, string>();
  for (const track of tracks) {
    if (track.kind !== "audio") continue;
    for (const clip of track.clips as readonly AudioClip[]) {
      active.set(clip.id, clip.assetPath);
    }
  }
  return active;
}
