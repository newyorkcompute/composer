export {
  MusicCapabilityUnsupportedError,
  type MusicAudioProvider,
  type MusicProviderSession,
} from "./music-audio-provider";
export { ElevenLabsMusicProvider } from "./elevenlabs-music-provider";
export { LyriaMusicProvider } from "./lyria-music-provider";
export {
  createMusicProviderRegistry,
  MusicProviderRegistry,
  type MusicProviderRegistryDeps,
} from "./music-provider-registry";
