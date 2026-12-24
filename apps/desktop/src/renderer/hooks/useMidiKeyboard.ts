"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { playbackEngine } from "@/lib/audio/playback-engine";
import { resolvePianoRollAuditionTrackId } from "@/lib/editor/piano-roll-audition";
import { midiKeyboards } from "@/lib/midi/midi-keyboards";
import type { Project } from "@composer/song";

/** Plays the selected MIDI track's instrument from any connected MIDI keyboard. */
export function useMidiKeyboard(project: Project): void {
  const projectRef = useRef(project);
  useLayoutEffect(() => {
    projectRef.current = project;
  });

  useEffect(() => {
    /** The track each held key sounds on, which may no longer be the selected one. */
    const heldOn = new Map<number, string>();
    const release = (pitch: number) => {
      const trackId = heldOn.get(pitch);
      if (trackId) playbackEngine.auditionMidiNoteOff(trackId, pitch);
      heldOn.delete(pitch);
    };

    const unsubscribe = midiKeyboards.subscribe(({ type, pitch, velocity }) => {
      release(pitch);
      if (type === "up") return;
      const trackId = resolvePianoRollAuditionTrackId(projectRef.current, null);
      if (!trackId) return;
      heldOn.set(pitch, trackId);
      playbackEngine.auditionMidiNoteOn(trackId, pitch, velocity);
    });
    // Without MIDI there is nothing to play. Recording reports the problem when it matters.
    midiKeyboards.connect().catch(() => undefined);

    return () => {
      unsubscribe();
      for (const pitch of [...heldOn.keys()]) release(pitch);
    };
  }, []);
}
