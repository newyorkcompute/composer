"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { midiKeyboards } from "@/lib/midi/midi-keyboards";
import { takesLetters, typingActionForCode } from "@/lib/midi/typing-keys";

const KEYBOARD_ID = "on-screen";
const SEMITONES_PER_OCTAVE = 12;
const VELOCITY_STEP = 16;
export const MAX_PITCH = 127;
/** C1 to C7, with C4 in the middle. */
const BASE_PITCHES = { min: 24, max: 96, default: 60 };
const VELOCITIES = { min: 15, max: MAX_PITCH, default: 95 };

export interface SoftwareKeyboardState {
  open: boolean;
  toggle: () => void;
  /** The pitch of the letter A, always a C. */
  basePitch: number;
  velocity: number;
  shiftOctave: (steps: 1 | -1) => void;
  shiftVelocity: (steps: 1 | -1) => void;
  press: (pitch: number, atMs: number) => void;
  release: (pitch: number, atMs: number) => void;
}

function clamp(value: number, { min, max }: { min: number; max: number }): number {
  return Math.min(max, Math.max(min, value));
}

/** Let go of whatever has focus, such as the chat box, so letters play notes. */
export function takeLettersBack(): void {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

/**
 * A keyboard played with letter keys or the mouse. It sends notes the way a MIDI
 * keyboard does, so they sound and record the same.
 */
export function useSoftwareKeyboard(): SoftwareKeyboardState {
  const [open, setOpen] = useState(false);
  const [basePitch, setBasePitch] = useState(BASE_PITCHES.default);
  const [velocity, setVelocity] = useState(VELOCITIES.default);

  const toggle = useCallback(() => {
    takeLettersBack();
    setOpen((wasOpen) => !wasOpen);
  }, []);
  const shiftOctave = useCallback((steps: 1 | -1) => {
    setBasePitch((pitch) => clamp(pitch + steps * SEMITONES_PER_OCTAVE, BASE_PITCHES));
  }, []);
  const shiftVelocity = useCallback((steps: 1 | -1) => {
    setVelocity((current) => clamp(current + steps * VELOCITY_STEP, VELOCITIES));
  }, []);
  const press = useCallback(
    (pitch: number, atMs: number) =>
      midiKeyboards.handleKey(KEYBOARD_ID, { type: "down", pitch, velocity, atMs }),
    [velocity],
  );
  const release = useCallback(
    (pitch: number, atMs: number) =>
      midiKeyboards.handleKey(KEYBOARD_ID, { type: "up", pitch, velocity: 0, atMs }),
    [],
  );

  const latest = useRef({ basePitch, press });
  useLayoutEffect(() => {
    latest.current = { basePitch, press };
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const isShortcut =
        event.code === "KeyK" &&
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey;
      if (!isShortcut || event.repeat) return;
      event.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggle]);

  useEffect(() => {
    if (!open) return;
    /** The pitch each held letter plays, which an octave change must not alter. */
    const pitches = new Map<string, number>();
    const releaseCode = (code: string, atMs: number) => {
      const pitch = pitches.get(code);
      if (pitch !== undefined) release(pitch, atMs);
      pitches.delete(code);
    };
    const releaseAll = (event: Event) => {
      for (const code of [...pitches.keys()]) releaseCode(code, event.timeStamp);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const action = typingActionForCode(event.code);
      if (!action || takesLetters(event.target)) return;
      // Runs before the app's shortcuts, which use some of the same letters.
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      if (action.type !== "note") {
        const shift = action.type === "octave" ? shiftOctave : shiftVelocity;
        shift(action.steps);
        return;
      }
      const pitch = latest.current.basePitch + action.semitone;
      releaseCode(event.code, event.timeStamp);
      pitches.set(event.code, pitch);
      latest.current.press(pitch, event.timeStamp);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      // macOS sends no key-up for letters let go while Command is down.
      if (event.key === "Meta") releaseAll(event);
      else releaseCode(event.code, event.timeStamp);
    };

    midiKeyboards.attach(KEYBOARD_ID);
    window.addEventListener("keydown", onKeyDown, { capture: true });
    window.addEventListener("keyup", onKeyUp, { capture: true });
    window.addEventListener("blur", releaseAll);
    return () => {
      window.removeEventListener("keydown", onKeyDown, { capture: true });
      window.removeEventListener("keyup", onKeyUp, { capture: true });
      window.removeEventListener("blur", releaseAll);
      midiKeyboards.detach(KEYBOARD_ID);
    };
  }, [open, release, shiftOctave, shiftVelocity]);

  return useMemo(
    () => ({ open, toggle, basePitch, velocity, shiftOctave, shiftVelocity, press, release }),
    [open, toggle, basePitch, velocity, shiftOctave, shiftVelocity, press, release],
  );
}
