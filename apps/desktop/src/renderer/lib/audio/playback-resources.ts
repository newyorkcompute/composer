import * as Tone from "tone";
import type { AudioClip, Track } from "@/lib/project";
import { resolveAudioClipStretchRate } from "@composer/desktop/shared/audio-clip-playback-timing";
import { assetByteCache } from "./asset-byte-cache";
import { assetUrl } from "./asset-url";
import { stretchAudioBuffer } from "./stretch-audio-buffer";

type CachedSource = {
  source: Tone.Player;
  assetPath: string;
  stretchRate: number;
};

type InFlightLoad = {
  promise: Promise<Tone.Player | null>;
  sessionGeneration: number;
  assetPath: string;
  stretchRate: number;
  loadToken: number;
};

/** Fade applied when a sounding clip is cut by a live edit. */
const CLIP_FADE_OUT_SECONDS = 0.01;
/** Covers Tone's scheduling lookahead plus the fade, after which a cut clip is silent. */
const CLIP_RELEASE_MS = 250;

/** About eleven minutes of stereo audio at 48 kHz. */
const MAX_PRELOADED_BYTES = 256 * 1024 * 1024;

export interface ActiveAudioClipResource {
  assetPath: string;
  stretchRate: number;
}

function sameResource(
  a: ActiveAudioClipResource | undefined,
  b: ActiveAudioClipResource | undefined,
): boolean {
  return a?.assetPath === b?.assetPath && a?.stretchRate === b?.stretchRate;
}

function bufferKey({ assetPath, stretchRate }: ActiveAudioClipResource): string {
  // Another project can use the same asset path for different audio.
  return `${assetByteCache.getNamespace()}:${stretchRate}:${assetPath}`;
}

function clipResource(
  clip: Pick<AudioClip, "assetPath" | "alignment">,
  tempoBpm: number,
): ActiveAudioClipResource {
  return {
    assetPath: clip.assetPath,
    stretchRate: resolveAudioClipStretchRate(clip.alignment, tempoBpm),
  };
}

/**
 * Manages Tone.Player and per-clip gain nodes with session-scoped invalidation.
 * Stale in-flight loads cannot repopulate the cache after project/session changes.
 */
export class PlaybackResourceCache {
  private sessionGeneration = 0;
  private sources = new Map<string, CachedSource>();
  private clipGains = new Map<string, Tone.Gain>();
  private loadingSources = new Map<string, InFlightLoad>();
  private clipLoadTokens = new Map<string, number>();
  /** Stretched audio, shared by every clip cut from the same loop, and preloaded takes. */
  private buffers = new Map<string, Promise<AudioBuffer>>();
  private preloaded: readonly ActiveAudioClipResource[] = [];
  private preloadKeys = "";
  /** Track id each clip's source→gain→channel graph is wired to, if connected. */
  private wiredClips = new Map<string, string>();

  beginSession(): number {
    this.sessionGeneration += 1;
    this.loadingSources.clear();
    this.clipLoadTokens.clear();
    return this.sessionGeneration;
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

  getLoadedSource(clipId: string): Tone.Player | null {
    const cached = this.sources.get(clipId);
    if (!cached?.source.loaded) return null;
    return cached.source;
  }

  pruneToActiveClips(activeClips: ReadonlyMap<string, ActiveAudioClipResource>): void {
    for (const clipId of [...this.sources.keys()]) {
      const expected = activeClips.get(clipId);
      const cached = this.sources.get(clipId);
      if (
        !expected ||
        !sameResource(cached, expected)
      ) {
        this.disposeSource(clipId);
      }
    }

    const activeBuffers = new Set(
      [...activeClips.values(), ...this.preloaded].map(bufferKey),
    );
    for (const key of this.buffers.keys()) {
      if (!activeBuffers.has(key)) this.buffers.delete(key);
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
    tempoBpm: number,
    sessionGeneration: number,
  ): Promise<Tone.Player | null> {
    if (!this.isCurrentSession(sessionGeneration)) return null;

    const identity = clipResource(clip, tempoBpm);
    const cached = this.sources.get(clip.id);
    if (cached?.source.loaded && sameResource(cached, identity)) {
      return cached.source;
    }
    if (cached && !sameResource(cached, identity)) {
      this.disposeSource(clip.id);
    }

    const inFlight = this.loadingSources.get(clip.id);
    if (inFlight) {
      if (!sameResource(inFlight, identity)) {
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
        if (loaded?.source.loaded && sameResource(loaded, identity)) {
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
      stretchRate: identity.stretchRate,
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
    identity: ActiveAudioClipResource,
    sessionGeneration: number,
    loadToken: number,
  ): Promise<Tone.Player | null> {
    const isCurrentLoad = () =>
      this.isCurrentSession(sessionGeneration) &&
      loadToken === this.currentLoadToken(clip.id);
    if (!isCurrentLoad()) return null;

    const existing = this.sources.get(clip.id);
    if (existing?.source.loaded && sameResource(existing, identity)) {
      return existing.source;
    }

    try {
      const source =
        identity.stretchRate === 1 && !this.buffers.has(bufferKey(identity))
          ? await this.createPlayer(identity.assetPath, isCurrentLoad)
          : new Tone.Player(await this.loadBuffer(identity));

      if (!source) return null;
      if (!isCurrentLoad()) {
        source.dispose();
        return null;
      }

      this.sources.set(clip.id, {
        source,
        assetPath: identity.assetPath,
        stretchRate: identity.stretchRate,
      });
      return source;
    } catch {
      return null;
    }
  }

  private async createPlayer(
    assetPath: string,
    isCurrentLoad: () => boolean,
  ): Promise<Tone.Player | null> {
    const url = await this.resolveAssetUrl(assetPath);
    if (!isCurrentLoad()) return null;
    const player = new Tone.Player();
    await player.load(url);
    return player;
  }

  /**
   * Decode audio before a clip needs it, so it can be swapped in without a gap.
   * Replaces what was preloaded before. Loads in order until the memory limit, and
   * leaves the rest to load when played.
   */
  preload(
    takes: readonly Pick<AudioClip, "assetPath" | "alignment">[],
    tempoBpm: number,
  ): void {
    const wanted = takes.map((take) => clipResource(take, tempoBpm));
    if (wanted.map(bufferKey).join() === this.preloadKeys) return;
    this.preloadKeys = wanted.map(bufferKey).join();
    this.preloaded = wanted;
    void this.loadWithinLimit(wanted);
  }

  /** Loads one take at a time, because the size is only known once it is decoded. */
  private async loadWithinLimit(
    wanted: readonly ActiveAudioClipResource[],
    index = 0,
    loadedBytes = 0,
  ): Promise<void> {
    if (index === wanted.length || this.preloaded !== wanted) return;
    // A take that cannot be loaded is reported when it is played.
    const buffer = await this.loadBuffer(wanted[index]!).catch(() => null);
    const bytes =
      loadedBytes +
      (buffer
        ? buffer.length * buffer.numberOfChannels * Float32Array.BYTES_PER_ELEMENT
        : 0);
    if (bytes < MAX_PRELOADED_BYTES) {
      return this.loadWithinLimit(wanted, index + 1, bytes);
    }
    if (this.preloaded === wanted) this.preloaded = wanted.slice(0, index + 1);
  }

  private loadBuffer(resource: ActiveAudioClipResource): Promise<AudioBuffer> {
    const key = bufferKey(resource);
    const existing = this.buffers.get(key);
    if (existing) return existing;

    const loading = (async () => {
      const bytes = await assetByteCache.fetchBytes(
        assetByteCache.getNamespace(),
        resource.assetPath,
      );
      const decoded = await Tone.getContext().decodeAudioData(bytes);
      return resource.stretchRate === 1
        ? decoded
        : stretchAudioBuffer(decoded, resource.stretchRate);
    })();
    this.buffers.set(key, loading);
    loading.catch(() => {
      // Let the next load retry.
      if (this.buffers.get(key) === loading) {
        this.buffers.delete(key);
      }
    });
    return loading;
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
  private disposeAfterRelease(clipId: string, source: Tone.Player): void {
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
  tempoBpm: number,
): Map<string, ActiveAudioClipResource> {
  const active = new Map<string, ActiveAudioClipResource>();
  for (const track of tracks) {
    if (track.kind !== "audio") continue;
    for (const clip of track.clips as readonly AudioClip[]) {
      active.set(clip.id, clipResource(clip, tempoBpm));
    }
  }
  return active;
}
