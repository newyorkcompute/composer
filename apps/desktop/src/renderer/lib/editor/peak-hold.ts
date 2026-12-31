import { linearToDb } from "@composer/ui/meter-levels";

/** The loudest a channel has been since playback started, in dB. It says so only when that changes. */
export function createPeakHold() {
  let peak = 0;
  let shownDb: number | null = null;
  let wasPlaying = false;
  const listeners = new Set<() => void>();

  const set = (next: number) => {
    peak = next;
    const nextDb = next === 0 ? null : Math.round(linearToDb(next) * 10) / 10;
    if (nextDb === shownDb) return;
    shownDb = nextDb;
    for (const listener of listeners) listener();
  };

  return {
    hear: (level: number, isPlaying: boolean) => {
      if (isPlaying && !wasPlaying) set(level);
      else if (level > peak) set(level);
      wasPlaying = isPlaying;
    },
    reset: () => set(0),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Null when nothing was heard. */
    getDb: () => shownDb,
  };
}
