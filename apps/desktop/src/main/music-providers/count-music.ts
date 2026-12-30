import type { CountUsage } from "../reports";
import type { MusicAudioProvider } from "./music-audio-provider";

/** What each job is called in the counts. A plan is only a draft, so it isn't one. */
const KINDS = {
  generate: "song",
  inpaint: "changed part",
  extend: "longer song",
  generateWithReference: "from audio",
  addLayer: "new part",
  separateStems: "stems",
} as const;

/** The same provider, but each job it finishes or fails is counted. Stopping one isn't a failure. */
export function countMusic(provider: MusicAudioProvider, count: CountUsage): MusicAudioProvider {
  return new Proxy(provider, {
    get(target, name) {
      const value: unknown = Reflect.get(target, name, target);
      if (typeof value !== "function") return value;
      if (!Object.hasOwn(KINDS, name)) return value.bind(target);
      const kind = KINDS[name as keyof typeof KINDS];
      return async (request: unknown, session: { signal: AbortSignal }) => {
        try {
          const result: unknown = await value.call(target, request, session);
          count("music made", { provider: target.id, kind, worked: true });
          return result;
        } catch (error) {
          if (!session.signal.aborted) count("music made", { provider: target.id, kind, worked: false });
          throw error;
        }
      };
    },
  });
}
