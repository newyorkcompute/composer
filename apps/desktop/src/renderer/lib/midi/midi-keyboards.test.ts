import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MidiAccessUnavailableError,
  MidiKeyboards,
  type MidiKeyEvent,
} from "./midi-keyboards";

type FakeInput = {
  id: string;
  type: "input";
  state: "connected" | "disconnected";
  onmidimessage?: (event: { data: Uint8Array; timeStamp: number }) => void;
};

function stubMidi(...ids: string[]) {
  const inputs = new Map<string, FakeInput>();
  const access = {
    inputs,
    onstatechange: undefined as ((event: { port: FakeInput }) => void) | undefined,
  };
  const requestMIDIAccess = vi.fn(async () => access);
  vi.stubGlobal("navigator", { requestMIDIAccess });

  const plugIn = (id: string) => {
    const input: FakeInput = { id, type: "input", state: "connected" };
    inputs.set(id, input);
    access.onstatechange?.({ port: input });
    return input;
  };
  const unplug = (input: FakeInput) => {
    inputs.delete(input.id);
    input.state = "disconnected";
    access.onstatechange?.({ port: input });
  };
  return { inputs: ids.map(plugIn), plugIn, unplug, requestMIDIAccess };
}

function send(input: FakeInput | undefined, ...data: number[]) {
  input?.onmidimessage?.({ data: new Uint8Array(data), timeStamp: 12 });
}

function listenTo(keyboards: MidiKeyboards): MidiKeyEvent[] {
  const events: MidiKeyEvent[] = [];
  keyboards.subscribe((event) => events.push(event));
  return events;
}

describe("MidiKeyboards", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reports keys on any channel, and skips everything else", async () => {
    const { inputs } = stubMidi("a");
    const keyboards = new MidiKeyboards();
    const events = listenTo(keyboards);
    expect(await keyboards.connect()).toBe(true);

    send(inputs[0], 0x93, 60, 80);
    send(inputs[0], 0xb0, 64, 127);
    send(inputs[0], 0xf8);
    send(inputs[0], 0x93, 60, 0);
    send(inputs[0], 0x90, 62, 90);
    send(inputs[0], 0x80, 62, 40);

    expect(events.map(({ type, pitch }) => [type, pitch])).toEqual([
      ["down", 60],
      ["up", 60],
      ["down", 62],
      ["up", 62],
    ]);
    expect(events[0]).toMatchObject({ velocity: 80, atMs: 12 });
  });

  it("hears a keyboard plugged in later, asking for access once", async () => {
    const { plugIn, requestMIDIAccess } = stubMidi();
    const keyboards = new MidiKeyboards();
    const events = listenTo(keyboards);
    expect(await keyboards.connect()).toBe(false);

    send(plugIn("late"), 0x90, 60, 100);

    expect(events).toHaveLength(1);
    expect(await keyboards.connect()).toBe(true);
    expect(requestMIDIAccess).toHaveBeenCalledOnce();
  });

  it("lets go of held keys when their keyboard is unplugged", async () => {
    const { inputs, unplug } = stubMidi("a", "b");
    const keyboards = new MidiKeyboards();
    const events = listenTo(keyboards);
    await keyboards.connect();
    send(inputs[0], 0x90, 60, 100);
    send(inputs[0], 0x90, 62, 100);
    send(inputs[0], 0x80, 62, 0);
    send(inputs[1], 0x90, 70, 100);
    events.length = 0;

    unplug(inputs[0]!);

    expect(events).toEqual([expect.objectContaining({ type: "up", pitch: 60 })]);
  });

  it("asks again after MIDI access fails", async () => {
    const { requestMIDIAccess } = stubMidi("a");
    requestMIDIAccess.mockRejectedValueOnce(new Error("NotAllowedError"));
    const keyboards = new MidiKeyboards();

    await expect(keyboards.connect()).rejects.toThrow(MidiAccessUnavailableError);
    expect(await keyboards.connect()).toBe(true);
  });

  it("counts an attached keyboard even where MIDI is unavailable", async () => {
    stubMidi().requestMIDIAccess.mockRejectedValue(new Error("no MIDI"));
    const keyboards = new MidiKeyboards();
    keyboards.attach("on-screen");
    expect(await keyboards.connect()).toBe(true);
    keyboards.detach("on-screen");
    await expect(keyboards.connect()).rejects.toThrow(MidiAccessUnavailableError);
  });
});
