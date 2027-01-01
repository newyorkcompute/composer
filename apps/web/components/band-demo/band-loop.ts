/** 8 bars at 84 beats a minute. The files are a little longer, because of how MP3 works. */
export const LOOP_SECONDS = (8 * 4 * 60) / 84;

const FILES = [
  new URL("./guitar.mp3", import.meta.url).href,
  new URL("./band.mp3", import.meta.url).href,
];

/** Seconds until the first sound, so that both recordings start together. */
const START_DELAY = 0.05;
/** Short enough to feel instant, and long enough not to click. */
const FADE_SECONDS = 0.02;

/** A guitar that plays over and over, and a band that can join it at any moment without a gap. */
export class BandLoop {
  #context?: AudioContext;
  #band?: GainNode;
  #recordings?: Promise<AudioBuffer[]>;
  #sources: AudioBufferSourceNode[] = [];
  #hasBand = false;
  /** When the loop would have started, had it played from its beginning without a pause. */
  #startedAt = 0;
  #position = 0;
  #isWanted = false;

  /** Seconds into the loop. */
  get position() {
    if (!this.#context || this.#sources.length === 0) return this.#position;
    // It stays where it was paused until the first sound.
    return Math.max(this.#position, this.#context.currentTime - this.#startedAt) % LOOP_SECONDS;
  }

  /** Call it from a press, or browsers keep it silent. Says whether it plays, as `pause` may come first. */
  async play(): Promise<boolean> {
    this.#isWanted = true;
    // Before the first wait, while the browser still counts it as part of the press.
    const context = (this.#context ??= new AudioContext());
    const resumed = context.resume();
    const recordings = await (this.#recordings ??= this.#load(context));
    await resumed;
    if (!this.#isWanted || this.#sources.length > 0) return this.#isWanted;

    this.#band = context.createGain();
    this.#band.gain.value = this.#hasBand ? 1 : 0;
    this.#band.connect(context.destination);
    const startsAt = context.currentTime + START_DELAY;
    this.#startedAt = startsAt - this.#position;
    this.#sources = recordings.map((buffer, index) => {
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.loopEnd = LOOP_SECONDS;
      source.connect(index === 0 || !this.#band ? context.destination : this.#band);
      source.start(startsAt, this.#position);
      return source;
    });
    return true;
  }

  pause() {
    this.#isWanted = false;
    this.#position = this.position;
    for (const source of this.#sources) source.stop();
    this.#sources = [];
  }

  setHasBand(hasBand: boolean) {
    this.#hasBand = hasBand;
    if (!this.#context) return;
    this.#band?.gain.setTargetAtTime(hasBand ? 1 : 0, this.#context.currentTime, FADE_SECONDS);
  }

  async #load(context: AudioContext) {
    try {
      return await Promise.all(
        FILES.map(async (url) => {
          const response = await fetch(url);
          if (!response.ok) throw new Error(`${url} answered ${response.status}`);
          return context.decodeAudioData(await response.arrayBuffer());
        }),
      );
    } catch (error) {
      // So that the next press asks for them again.
      this.#recordings = undefined;
      throw error;
    }
  }
}
