import { createNoteId, type Beat, type MidiNote } from "@/lib/project";

export class MidiAccessUnavailableError extends Error {
  constructor(message = "MIDI input is unavailable.") {
    super(message);
    this.name = "MidiAccessUnavailableError";
  }
}

type ActiveNote = {
  startBeat: Beat;
  velocity: number;
};

export type MidiInputRecorderDeps = {
  requestMIDIAccess?: () => Promise<MIDIAccessLike>;
  getCurrentBeat?: () => Beat;
  onMessage?: (handler: (data: Uint8Array) => void) => () => void;
};

export type MIDIAccessLike = {
  inputs: Map<string, MIDIInputLike>;
};

export type MIDIInputLike = {
  onmidimessage: ((event: { data: Uint8Array }) => void) | null;
};

export class MidiInputRecorder {
  /** Null while the song is not being heard. Notes played then are ignored. */
  private readonly getCurrentBeat: () => Beat | null;
  private readonly activeNotes = new Map<number, ActiveNote>();
  private readonly notes: MidiNote[] = [];
  private disposeMessageHandler: (() => void) | null = null;

  constructor(getCurrentBeat: () => Beat | null) {
    this.getCurrentBeat = getCurrentBeat;
  }

  handleMessage(data: Uint8Array, beat?: Beat): void {
    if (data.length < 2) return;

    const status = data[0] ?? 0;
    const messageType = status & 0xf0;
    const note = data[1] ?? 0;
    const velocity = data[2] ?? 0;
    const currentBeat = beat ?? this.getCurrentBeat();
    if (currentBeat === null) return;

    if (messageType === 0x90 && velocity > 0) {
      this.activeNotes.set(note, { startBeat: currentBeat, velocity });
      return;
    }

    if (messageType === 0x80 || (messageType === 0x90 && velocity === 0)) {
      const active = this.activeNotes.get(note);
      if (!active) return;
      this.activeNotes.delete(note);
      // No time has passed while the beat waits for the count-in to finish.
      if (currentBeat === active.startBeat) return;
      this.notes.push({
        id: createNoteId("record"),
        pitch: note,
        startBeat: active.startBeat,
        durationBeats: Math.max(0.0625, currentBeat - active.startBeat),
        velocity: active.velocity,
      });
    }
  }

  /** Stop, ending any held notes at `endBeat`. */
  finish(endBeat: Beat): MidiNote[] {
    for (const [pitch, active] of this.activeNotes) {
      this.notes.push({
        id: createNoteId("record"),
        pitch,
        startBeat: active.startBeat,
        durationBeats: Math.max(0.0625, endBeat - active.startBeat),
        velocity: active.velocity,
      });
    }
    this.activeNotes.clear();
    this.disposeMessageHandler?.();
    this.disposeMessageHandler = null;
    const recorded = [...this.notes];
    this.notes.length = 0;
    return recorded;
  }

  cancel(): void {
    this.activeNotes.clear();
    this.notes.length = 0;
    this.disposeMessageHandler?.();
    this.disposeMessageHandler = null;
  }

  async start(deps: MidiInputRecorderDeps = {}): Promise<void> {
    if (this.disposeMessageHandler) return;

    if (deps.onMessage) {
      this.disposeMessageHandler = deps.onMessage((data) => {
        this.handleMessage(data);
      });
      return;
    }

    const requestMIDIAccess =
      deps.requestMIDIAccess ??
      (() => {
        if (typeof navigator.requestMIDIAccess !== "function") {
          return Promise.reject(new MidiAccessUnavailableError());
        }
        return navigator.requestMIDIAccess();
      });

    const access = await requestMIDIAccess().catch(() => {
      throw new MidiAccessUnavailableError();
    });

    const handlers: Array<{
      input: MIDIInputLike;
      handler: (event: { data: Uint8Array }) => void;
    }> = [];

    for (const input of access.inputs.values()) {
      const midiInput = input as MIDIInputLike;
      const handler = (event: { data: Uint8Array }) => {
        this.handleMessage(event.data);
      };
      midiInput.onmidimessage = handler;
      handlers.push({ input: midiInput, handler });
    }

    this.disposeMessageHandler = () => {
      for (const { input, handler } of handlers) {
        if (input.onmidimessage === handler) {
          input.onmidimessage = null;
        }
      }
    };
  }
}
