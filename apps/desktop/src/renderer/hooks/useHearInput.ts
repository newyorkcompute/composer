"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useNoticeToast, type Notice } from "@/hooks/useNoticeToast";
import { useProjectContent, useProjectSelection } from "@/hooks/useProjectStore";
import { hearInput, onInputLost, setInputTrack, stopHearingInput } from "@/lib/audio/audio-engine";
import { closeMicrophone, openMicrophone } from "@/lib/audio/microphone";
import { getRecordingInputId, onRecordingInputChange } from "@/lib/audio/recording-input";
import { isSoundOutputWireless } from "@/lib/audio/sound-output";
import { resolveRecordingTargetTrackId } from "@/lib/editor/record-apply";

const LOSS_MESSAGES: Record<Parameters<Parameters<typeof onInputLost>[0]>[0], string> = {
  howls: "Plug in headphones to hear yourself. Through the speakers, the microphone would howl.",
  missing: "The microphone was disconnected, so you don’t hear it any more.",
  off: "To hear yourself, turn on the new audio engine in Settings.",
  failed: "The audio engine stopped working, so you don’t hear the microphone any more.",
};

const WIRELESS_NOTICE: Notice = {
  kind: "info",
  message: "Bluetooth plays your voice back late. With wired headphones you hear it at once.",
};

/** Asks for permission if needed, and returns the name of the chosen microphone. */
async function findMicrophone(): Promise<string> {
  const stream = await openMicrophone();
  const label = getRecordingInputId() ? stream.getAudioTracks()[0]?.label : "";
  closeMicrophone(stream);
  return label ?? "";
}

/**
 * Plays the microphone back through the track that a recording would go on. That track stays the
 * same until the recording ends, whatever is selected meanwhile.
 */
export function useHearInput(isRecording: boolean): { isOn: boolean; toggle: () => void } {
  const { tracks } = useProjectContent().project;
  const { trackIds } = useProjectSelection().selection;
  const [isOn, setIsOn] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  useNoticeToast("hear-input", notice, setNotice);
  /** Counts up with each change of mind, since opening a microphone can take a while. */
  const wish = useRef(0);

  const targetId = resolveRecordingTargetTrackId(tracks, trackIds);
  const isAudioTrack = tracks.some(({ id, kind }) => id === targetId && kind === "audio");
  const inputTrackId = targetId !== undefined && isAudioTrack ? targetId : null;
  useEffect(() => {
    if (!isRecording) setInputTrack(inputTrackId);
  }, [inputTrackId, isRecording]);

  const turnOff = useCallback((problem?: string) => {
    wish.current += 1;
    stopHearingInput();
    setIsOn(false);
    if (problem) setNotice({ kind: "error", message: problem });
  }, []);

  const turnOn = useCallback(async () => {
    const own = (wish.current += 1);
    // One from before may still be heard, and its loss would end this one.
    stopHearingInput();
    setNotice(null);
    setIsOn(true);
    try {
      const label = await findMicrophone();
      const isWireless = await isSoundOutputWireless();
      if (wish.current !== own) return;
      if (!hearInput(label)) turnOff(LOSS_MESSAGES.off);
      else if (isWireless) setNotice(WIRELESS_NOTICE);
    } catch (error) {
      if (wish.current !== own) return;
      turnOff(error instanceof Error ? error.message : "Could not open the microphone.");
    }
  }, [turnOff]);

  useEffect(() => onInputLost((loss) => turnOff(LOSS_MESSAGES[loss])), [turnOff]);
  useEffect(() => (isOn ? onRecordingInputChange(() => void turnOn()) : undefined), [isOn, turnOn]);
  useEffect(() => () => turnOff(), [turnOff]);

  return { isOn, toggle: () => (isOn ? turnOff() : void turnOn()) };
}
