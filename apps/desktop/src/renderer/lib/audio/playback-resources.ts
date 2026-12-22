import * as Tone from "tone";
import type { AudioClip, Track } from "@/lib/project";
import {
  resolveAudioClipPlayerKind,
  STRETCH_GRAIN_DETUNE_CENTS,
  STRETCH_GRAIN_OVERLAP_SECONDS,
  STRETCH_GRAIN_SIZE_SECONDS,
  type AudioPlaybackPlayerKind,
} from "@composer/desktop/shared/audio-clip-playback-timing";
import { assetByteCache } from "./asset-byte-cache";
import { assetUrl } from "./asset-url";

export type PlaybackAudioSource = Tone.Player | Tone.GrainPlayer;

type CachedSource = {
  source: PlaybackAudioSource;
  assetPath: string;
  playerKind: AudioPlaybackPlayerKind;
};

type InFlightLoad = {
  promise: Promise<PlaybackAudioSource | null>;
  sessionGeneration: number;
  assetPath: string;
  playerKind: AudioPlaybackPlayerKind;
  loadToken: number;
};

/** Fade applied when a sounding clip is cut by a live edit. */
const CLIP_FADE_OUT_SECONDS = 0.01;
/** Covers Tone's scheduling lookahead plus the fade, after which a cut clip is silent. */
const CLIP_RELEASE_MS = 250;

type SourceIdentity = {
  assetPath: string;
  playerKind: AudioPlaybackPlayerKind;
};

export interface ActiveAudioClipResource {
  assetPath: string;
  playerKind: AudioPlaybackPlayerKind;
}

/**
 * Manages Tone.Player / Tone.GrainPlayer and per-clip gain nodes with session-scoped invalidation.
 * Stale in-flight loads cannot repopulate the cache after project/session changes.
 */
export class PlaybackResourceCache {
  private sessionGeneration = 0;
  private sources = new Map<string, CachedSource>();
  private clipGains = new Map<string, Tone.Gain>();
  private loadingSources = new Map<string, InFlightLoad>();
  private clipLoadTokens = new Map<string, number>();
  /** Track id each clip's source→gain→channel graph is wired to, if connected. */
  private wiredClips = new Map<string, string>();

  beginSession(): number {
    this.sessionGeneration += 1;
    this.loadingSources.clear();
    this.clipLoadTokens.clear();
    return this.sessionGeneration;
  }

  private sourceIdentity(clip: AudioClip): SourceIdentity {
    return {
      assetPath: clip.assetPath,
      playerKind: resolveAudioClipPlayerKind(clip.alignment),
    };
  }

  private currentLoadToken(clipId: string): number {
    return this.clipLoadTokens.get(clipId) ?? 0;
  }

  private bumpLoadToken(clipId: string): number {
    const next = this.currentLoadToken(clipId) + 1;
    this.clipLoadTokens.set(clipId, next);
    return next;
  }

  private invalidateClipLoad(clipId: string): void {
    this.bumpLoadToken(clipId);
    this.loadingSources.delete(clipId);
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
   * Wire source → clip gain → track channel once per clip/track pair.
   * Subsequent schedule windows only need gain automation updates.
   */
  ensureClipWired(
    clipId: string,
    trackId: string,
    destination: Tone.ToneAudioNode,
  ): void {
    if (this.wiredClips.get(clipId) === trackId) return;

    const cached = this.sources.get(clipId);
    if (!cached) return;

    const clipGain = this.getClipGain(clipId);

    if (this.wiredClips.has(clipId)) {
      this.disconnectClipWiring(clipId);
    }

    cached.source.connect(clipGain);
    clipGain.connect(destination);
    this.wiredClips.set(clipId, trackId);
  }

  resetClipGains(now = Tone.now()): void {
    for (const clipGain of this.clipGains.values()) {
      clipGain.gain.cancelScheduledValues(now);
      clipGain.gain.setValueAtTime(1, now);
    }
  }

  getLoadedSource(clipId: string): PlaybackAudioSource | null {
    const cached = this.sources.get(clipId);
    if (!cached?.source.loaded) return null;
    return cached.source;
  }

  /** @deprecated Use {@link getLoadedSource}. */
  getLoadedPlayer(clipId: string): Tone.Player | null {
    const source = this.getLoadedSource(clipId);
    return source instanceof Tone.Player ? source : null;
  }

  pruneToActiveClips(activeClips: ReadonlyMap<string, ActiveAudioClipResource>): void {
    for (const clipId of [...this.sources.keys()]) {
      const expected = activeClips.get(clipId);
      const cached = this.sources.get(clipId);
      if (
        !expected ||
        cached?.assetPath !== expected.assetPath ||
        cached?.playerKind !== expected.playerKind
      ) {
        this.disposeSource(clipId);
      }
    }

    for (const clipId of [...this.clipGains.keys()]) {
      if (!activeClips.has(clipId)) {
        this.disposeClipGain(clipId);
      }
    }
  }

  /** Fade a sounding clip to silence, leaving its source loaded for reuse. */
  fadeOutClip(clipId: string, now = Tone.now()): void {
    const source = this.sources.get(clipId)?.source;
    if (source?.state !== "started") return;
    const { gain } = this.getClipGain(clipId);
    gain.cancelAndHoldAtTime(now);
    gain.linearRampToValueAtTime(0, now + CLIP_FADE_OUT_SECONDS);
    source.stop(now + CLIP_FADE_OUT_SECONDS);
  }

  stopPlayers(): void {
    for (const { source } of this.sources.values()) {
      try {
        source.stop();
      } catch {
        // Source may not have started yet.
      }
    }
    this.disconnectAllClipWiring();
    this.resetClipGains();
  }

  async loadSource(
    clip: AudioClip,
    sessionGeneration: number,
  ): Promise<PlaybackAudioSource | null> {
    if (!this.isCurrentSession(sessionGeneration)) return null;

    const identity = this.sourceIdentity(clip);
    const cached = this.sources.get(clip.id);
    if (
      cached?.source.loaded &&
      cached.assetPath === identity.assetPath &&
      cached.playerKind === identity.playerKind
    ) {
      return cached.source;
    }
    if (
      cached &&
      (cached.assetPath !== identity.assetPath || cached.playerKind !== identity.playerKind)
    ) {
      this.disposeSource(clip.id);
    }

    const inFlight = this.loadingSources.get(clip.id);
    if (inFlight) {
      if (
        inFlight.assetPath !== identity.assetPath ||
        inFlight.playerKind !== identity.playerKind
      ) {
        this.invalidateClipLoad(clip.id);
      } else {
        const source = await inFlight.promise;
        if (
          !this.isCurrentSession(sessionGeneration) ||
          inFlight.sessionGeneration !== this.sessionGeneration ||
          inFlight.loadToken !== this.currentLoadToken(clip.id)
        ) {
          source?.dispose();
          return null;
        }
        const loaded = this.sources.get(clip.id);
        if (
          loaded?.source.loaded &&
          loaded.assetPath === identity.assetPath &&
          loaded.playerKind === identity.playerKind
        ) {
          return loaded.source;
        }
        return null;
      }
    }

    const loadToken = this.currentLoadToken(clip.id);
    const loadPromise = this.createSource(clip, identity, sessionGeneration, loadToken);
    this.loadingSources.set(clip.id, {
      promise: loadPromise,
      sessionGeneration,
      assetPath: identity.assetPath,
      playerKind: identity.playerKind,
      loadToken,
    });
    try {
      return await loadPromise;
    } finally {
      const current = this.loadingSources.get(clip.id);
      if (current?.promise === loadPromise) {
        this.loadingSources.delete(clip.id);
      }
    }
  }

  /** @deprecated Use {@link loadSource}. */
  async loadPlayer(
    clip: AudioClip,
    sessionGeneration: number,
  ): Promise<Tone.Player | null> {
    const source = await this.loadSource(clip, sessionGeneration);
    return source instanceof Tone.Player ? source : null;
  }

  private async resolveAssetUrl(assetPath: string): Promise<string> {
    try {
      const namespace = assetByteCache.getNamespace();
      return await assetByteCache.getBlobUrl(namespace, assetPath);
    } catch {
      return assetUrl(assetPath);
    }
  }

  private async createSource(
    clip: AudioClip,
    identity: SourceIdentity,
    sessionGeneration: number,
    loadToken: number,
  ): Promise<PlaybackAudioSource | null> {
    if (!this.isCurrentSession(sessionGeneration)) return null;
    if (loadToken !== this.currentLoadToken(clip.id)) return null;

    const existing = this.sources.get(clip.id);
    if (
      existing?.source.loaded &&
      existing.assetPath === identity.assetPath &&
      existing.playerKind === identity.playerKind
    ) {
      return existing.source;
    }

    try {
      const url = await this.resolveAssetUrl(identity.assetPath);
      if (
        !this.isCurrentSession(sessionGeneration) ||
        loadToken !== this.currentLoadToken(clip.id)
      ) {
        return null;
      }

      const source =
        identity.playerKind === "grainPlayer"
          ? await this.createGrainPlayer(url, sessionGeneration, loadToken, clip.id)
          : await this.createPlayer(url, sessionGeneration, loadToken, clip.id);

      if (!source) return null;
      if (
        !this.isCurrentSession(sessionGeneration) ||
        loadToken !== this.currentLoadToken(clip.id)
      ) {
        source.dispose();
        return null;
      }

      this.sources.set(clip.id, {
        source,
        assetPath: identity.assetPath,
        playerKind: identity.playerKind,
      });
      return source;
    } catch {
      return null;
    }
  }

  private async createPlayer(
    url: string,
    sessionGeneration: number,
    loadToken: number,
    clipId: string,
  ): Promise<Tone.Player | null> {
    const player = new Tone.Player();
    await player.load(url);

    if (
      !this.isCurrentSession(sessionGeneration) ||
      loadToken !== this.currentLoadToken(clipId)
    ) {
      player.dispose();
      return null;
    }

    return player;
  }

  private async createGrainPlayer(
    url: string,
    sessionGeneration: number,
    loadToken: number,
    clipId: string,
  ): Promise<Tone.GrainPlayer | null> {
    try {
      const grainPlayer = await new Promise<Tone.GrainPlayer>((resolve, reject) => {
        const player = new Tone.GrainPlayer({
          url,
          grainSize: STRETCH_GRAIN_SIZE_SECONDS,
          overlap: STRETCH_GRAIN_OVERLAP_SECONDS,
          detune: STRETCH_GRAIN_DETUNE_CENTS,
          onload: () => {
            queueMicrotask(() => resolve(player));
          },
          onerror: (error: Error) => {
            try {
              player.dispose();
            } catch {
              // Player may already be partially torn down.
            }
            reject(error);
          },
        });
      });

      if (
        !this.isCurrentSession(sessionGeneration) ||
        loadToken !== this.currentLoadToken(clipId)
      ) {
        grainPlayer.dispose();
        return null;
      }

      return grainPlayer;
    } catch {
      return null;
    }
  }

  private disconnectClipWiring(clipId: string): void {
    const cached = this.sources.get(clipId);
    if (cached) {
      try {
        cached.source.disconnect();
      } catch {
        // Source may already be disconnected.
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

  private disposeSource(clipId: string): void {
    const source = this.sources.get(clipId)?.source;
    if (source?.state === "started") {
      this.disposeAfterRelease(clipId, source);
    } else {
      this.disconnectClipWiring(clipId);
      source?.dispose();
    }
    this.sources.delete(clipId);
    this.loadingSources.delete(clipId);
    this.invalidateClipLoad(clipId);
  }

  /** Detach a sounding source and its gain so they can fade out while a new one loads. */
  private disposeAfterRelease(clipId: string, source: PlaybackAudioSource): void {
    this.fadeOutClip(clipId);
    const gain = this.clipGains.get(clipId);
    this.clipGains.delete(clipId);
    this.wiredClips.delete(clipId);
    setTimeout(() => {
      source.dispose();
      gain?.dispose();
    }, CLIP_RELEASE_MS);
  }

  private disposeClipGain(clipId: string): void {
    this.disconnectClipWiring(clipId);
    this.clipGains.get(clipId)?.dispose();
    this.clipGains.delete(clipId);
  }

  disposeAll(): void {
    for (const clipId of [...this.sources.keys()]) {
      this.disposeSource(clipId);
    }
    for (const clipId of [...this.clipGains.keys()]) {
      this.disposeClipGain(clipId);
    }
    this.loadingSources.clear();
    this.wiredClips.clear();
  }
}

export function activeAudioClipResources(
  tracks: readonly Track[],
): Map<string, ActiveAudioClipResource> {
  const active = new Map<string, ActiveAudioClipResource>();
  for (const track of tracks) {
    if (track.kind !== "audio") continue;
    for (const clip of track.clips as readonly AudioClip[]) {
      active.set(clip.id, {
        assetPath: clip.assetPath,
        playerKind: resolveAudioClipPlayerKind(clip.alignment),
      });
    }
  }
  return active;
}

/** @deprecated Use {@link activeAudioClipResources}. */
export function activeAudioClipPaths(tracks: readonly Track[]): Map<string, string> {
  const active = new Map<string, string>();
  for (const [clipId, resource] of activeAudioClipResources(tracks)) {
    active.set(clipId, resource.assetPath);
  }
  return active;
}
