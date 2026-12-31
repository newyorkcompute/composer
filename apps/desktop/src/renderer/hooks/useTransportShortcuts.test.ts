// @vitest-environment jsdom
import "../../test/setup-react";
import { fireEvent, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTransportShortcuts } from "./useTransportShortcuts";

const locks = vi.hoisted(() => ({ bounceActive: false }));
vi.mock("@/lib/audio/bounce-lock", () => ({ isBounceActive: () => locks.bounceActive }));

const toggle = vi.fn();
const goToStart = vi.fn();
const toggleCycle = vi.fn();
const actions = {
  "toggle-playback": toggle,
  "go-to-start": goToStart,
  record: vi.fn(),
  "toggle-cycle": toggleCycle,
  "cycle-selection": vi.fn(),
  "toggle-metronome": vi.fn(),
  "toggle-mixer": vi.fn(),
};
/** False when the shortcut took the key, so that the browser does not press the button. */
const pressSpace = (target: Element) => fireEvent.keyDown(target, { key: " " });

function add(html: string, selector: string): Element {
  document.body.innerHTML = html;
  return document.querySelector(selector)!;
}

describe("useTransportShortcuts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    locks.bounceActive = false;
    renderHook(() => useTransportShortcuts(actions));
  });
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("plays or stops the song", () => {
    pressSpace(document.body);
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it("leaves text fields alone, and does nothing during an export", () => {
    pressSpace(add("<input>", "input"));
    locks.bounceActive = true;
    pressSpace(document.body);
    expect(toggle).not.toHaveBeenCalled();
  });

  it("plays after a volume fader was moved, but not from one in a dialog", () => {
    pressSpace(add('<div role="dialog"><input type="range"></div>', "input"));
    expect(toggle).not.toHaveBeenCalled();
    pressSpace(add('<input type="range">', "input"));
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it("plays instead of pressing a button again that was just clicked", () => {
    const button = add("<button><svg></svg></button>", "button");
    fireEvent.pointerDown(button.firstElementChild!);
    expect(pressSpace(button)).toBe(false);
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it("plays without the clip that was just clicked getting the key", () => {
    const clip = add('<div role="button" data-clip-id="clip"><i></i></div>', "[data-clip-id]");
    const onClipKey = vi.fn();
    clip.addEventListener("keydown", onClipKey);
    fireEvent.pointerDown(clip.firstElementChild!);
    pressSpace(clip);
    expect(toggle).toHaveBeenCalledTimes(1);
    expect(onClipKey).not.toHaveBeenCalled();
  });

  it("presses a button that was reached with the keyboard", () => {
    const button = add("<button>Mute</button>", "button");
    expect(pressSpace(button)).toBe(true);
    fireEvent.pointerDown(button);
    fireEvent.keyDown(button, { key: "Tab" });
    expect(pressSpace(button)).toBe(true);
    expect(toggle).not.toHaveBeenCalled();
  });

  it("leaves dialogs alone", () => {
    const button = add('<div role="dialog"><button>OK</button></div>', "button");
    fireEvent.pointerDown(button);
    pressSpace(button);
    expect(toggle).not.toHaveBeenCalled();
  });

  it("goes to the start with Return, but not from a section or a dialog", () => {
    const clip = add('<div role="button" data-clip-id="clip"></div>', "[data-clip-id]");
    fireEvent.pointerDown(clip);
    fireEvent.keyDown(clip, { key: "Enter" });
    expect(goToStart).toHaveBeenCalledTimes(1);

    const section = add('<button class="editor-section-chip">Verse</button>', "button");
    fireEvent.pointerDown(section);
    fireEvent.keyDown(section, { key: "Enter" });
    fireEvent.keyDown(add('<div role="dialog"></div>', "div"), { key: "Enter" });
    expect(goToStart).toHaveBeenCalledTimes(1);
  });

  it("plays the song with Space from a sample, but leaves Return to play the sample", () => {
    const sample = add('<div role="treeitem" tabindex="0">Kick</div>', "div");
    pressSpace(sample);
    expect(toggle).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(sample, { key: "Enter" });
    expect(goToStart).not.toHaveBeenCalled();
  });

  it("plays with Space after a click on a choice, instead of picking it again", () => {
    const choice = add('<span role="radio" tabindex="0">Loops</span>', "span");
    fireEvent.pointerDown(choice);
    pressSpace(choice);
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it("takes letters from a focused button, but not from text or the on-screen keyboard", () => {
    fireEvent.keyDown(add("<button>Play</button>", "button"), { key: "c" });
    expect(toggleCycle).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(add("<textarea></textarea>", "textarea"), { key: "c" });
    const playNote = (event: Event) => event.stopImmediatePropagation();
    window.addEventListener("keydown", playNote, { capture: true });
    fireEvent.keyDown(document.body, { key: "c" });
    window.removeEventListener("keydown", playNote, { capture: true });
    expect(toggleCycle).toHaveBeenCalledTimes(1);
  });
});
