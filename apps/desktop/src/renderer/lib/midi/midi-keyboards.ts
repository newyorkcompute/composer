export class MidiAccessUnavailableError extends Error {
  constructor() {
    super("Composer can't reach MIDI devices on this computer.");
    this.name = "MidiAccessUnavailableError";
  }
}

export class MidiKeyboardMissingError extends Error {
  constructor() {
    super("No MIDI keyboard found. Connect one and try again.");
    this.name = "MidiKeyboardMissingError";
  }
}

export type MidiKeyEvent = {
  type: "down" | "up";
  pitch: number;
  /** 0 to 127. */
  velocity: number;
  /** When the key moved, on the `performance.now()` clock. */
  atMs: number;
};

type KeyListener = (event: MidiKeyEvent) => void;

const NOTE_OFF = 0x80;
const NOTE_ON = 0x90;

function parseKeyEvent(data: Uint8Array, atMs: number): MidiKeyEvent | null {
  const [status = 0, pitch = 0, velocity = 0] = data;
  const message = status & 0xf0;
  if (message !== NOTE_ON && message !== NOTE_OFF) return null;
  // Many keyboards send a note-on without velocity instead of a note-off.
  const type = message === NOTE_ON && velocity > 0 ? "down" : "up";
  return { type, pitch, velocity, atMs };
}

/** Every key press on every connected MIDI keyboard, including ones plugged in later. */
export class MidiKeyboards {
  private readonly listeners = new Set<KeyListener>();
  /** Pitches held on each input, so unplugging it lets them go. */
  private readonly held = new Map<string, Set<number>>();
  private access: Promise<MIDIAccess> | null = null;

  subscribe(listener: KeyListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Start listening. Resolves to whether a keyboard is connected right now. */
  async connect(): Promise<boolean> {
    this.access ??= this.openAccess();
    try {
      return (await this.access).inputs.size > 0;
    } catch {
      this.access = null;
      throw new MidiAccessUnavailableError();
    }
  }

  private async openAccess(): Promise<MIDIAccess> {
    const access = await navigator.requestMIDIAccess();
    access.onstatechange = ({ port }) => {
      if (port?.type !== "input") return;
      if (port.state === "connected") this.listen(port as MIDIInput);
      else this.releaseHeld(port.id);
    };
    for (const input of access.inputs.values()) this.listen(input);
    return access;
  }

  private listen(input: MIDIInput): void {
    input.onmidimessage = ({ data, timeStamp }) => {
      const event = data && parseKeyEvent(data, timeStamp);
      if (!event) return;
      this.trackHeld(input.id, event);
      this.emit(event);
    };
  }

  private trackHeld(inputId: string, { type, pitch }: MidiKeyEvent): void {
    const held = this.held.get(inputId) ?? new Set();
    this.held.set(inputId, held);
    if (type === "down") held.add(pitch);
    else held.delete(pitch);
  }

  private releaseHeld(inputId: string): void {
    const held = this.held.get(inputId) ?? [];
    this.held.delete(inputId);
    for (const pitch of held) {
      this.emit({ type: "up", pitch, velocity: 0, atMs: performance.now() });
    }
  }

  private emit(event: MidiKeyEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}

export const midiKeyboards = new MidiKeyboards();
