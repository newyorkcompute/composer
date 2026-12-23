export class MidiAccessUnavailableError extends Error {
  constructor() {
    super("Composer can't reach MIDI devices on this computer.");
    this.name = "MidiAccessUnavailableError";
  }
}

export class MidiKeyboardMissingError extends Error {
  constructor() {
    super("No MIDI keyboard found. Connect one, or open the on-screen keyboard.");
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

/** Every key press on every keyboard: MIDI ones, including any plugged in later, and on-screen. */
export class MidiKeyboards {
  private readonly listeners = new Set<KeyListener>();
  /** Pitches held on each connected keyboard, so disconnecting it lets them go. */
  private readonly held = new Map<string, Set<number>>();
  private access: Promise<MIDIAccess> | null = null;

  subscribe(listener: KeyListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Listen for MIDI keyboards. Resolves to whether any keyboard is connected right now. */
  async connect(): Promise<boolean> {
    this.access ??= this.openAccess();
    try {
      await this.access;
    } catch {
      this.access = null;
      if (this.held.size === 0) throw new MidiAccessUnavailableError();
    }
    return this.held.size > 0;
  }

  attach(keyboardId: string): void {
    if (!this.held.has(keyboardId)) this.held.set(keyboardId, new Set());
  }

  /** Disconnect a keyboard, letting go of the keys held on it. */
  detach(keyboardId: string): void {
    const held = this.held.get(keyboardId) ?? [];
    this.held.delete(keyboardId);
    for (const pitch of held) {
      this.emit({ type: "up", pitch, velocity: 0, atMs: performance.now() });
    }
  }

  /** Report a key on an attached keyboard. */
  handleKey(keyboardId: string, event: MidiKeyEvent): void {
    const held = this.held.get(keyboardId);
    if (!held) return;
    if (event.type === "down") held.add(event.pitch);
    else held.delete(event.pitch);
    this.emit(event);
  }

  private async openAccess(): Promise<MIDIAccess> {
    const access = await navigator.requestMIDIAccess();
    access.onstatechange = ({ port }) => {
      if (port?.type !== "input") return;
      if (port.state === "connected") this.listen(port as MIDIInput);
      else this.detach(port.id);
    };
    for (const input of access.inputs.values()) this.listen(input);
    return access;
  }

  private listen(input: MIDIInput): void {
    this.attach(input.id);
    input.onmidimessage = ({ data, timeStamp }) => {
      const event = data && parseKeyEvent(data, timeStamp);
      if (event) this.handleKey(input.id, event);
    };
  }

  private emit(event: MidiKeyEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}

export const midiKeyboards = new MidiKeyboards();
