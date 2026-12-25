// @vitest-environment jsdom
import "../../test/setup-react";
import { fireEvent, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSpaceTransportShortcut } from "./useSpaceTransportShortcut";

const locks = vi.hoisted(() => ({ bounceActive: false }));
vi.mock("@/lib/audio/bounce-lock", () => ({ isBounceActive: () => locks.bounceActive }));

const toggle = vi.fn();
/** False when the shortcut took the key, so that the browser does not press the button. */
const pressSpace = (target: Element) => fireEvent.keyDown(target, { key: " " });

function add(html: string, selector: string): Element {
  document.body.innerHTML = html;
  return document.querySelector(selector)!;
}

describe("useSpaceTransportShortcut", () => {
  beforeEach(() => {
    toggle.mockClear();
    locks.bounceActive = false;
    renderHook(() => useSpaceTransportShortcut(toggle));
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
});
