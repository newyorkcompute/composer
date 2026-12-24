"use client";

import { useRef, useState } from "react";
import { playbackEngine } from "@/lib/audio/playback-engine";
import type { StoreAction } from "@composer/song";
import { DeviceParamSlider } from "./DeviceParamSlider";

export type Send = {
  channelId: string;
  effectId: string;
  /** The other end: the effect on a track's panel, the track on an effect's. */
  label: string;
  amount: number;
};

function SendSlider({
  send: { channelId, effectId, label, amount },
  dispatch,
}: {
  send: Send;
  dispatch: (action: StoreAction) => void;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const isCancelledRef = useRef(false);
  const shown = draft ?? amount;

  return (
    <DeviceParamSlider
      label={label}
      text={`${Math.round(shown * 100)}%`}
      value={shown}
      min={0}
      max={1}
      step={0.01}
      disabled={false}
      onBegin={() => {
        isCancelledRef.current = false;
      }}
      onPreview={(next) => {
        if (isCancelledRef.current) return;
        setDraft(next);
        playbackEngine.previewSend(channelId, effectId, next);
      }}
      onCommit={() => {
        isCancelledRef.current = false;
        setDraft(null);
        if (draft === null || draft === amount) return;
        dispatch({ type: "SET_SEND", channelId, effectId, amount: draft });
      }}
      onCancel={() => {
        if (draft === null) return;
        isCancelledRef.current = true;
        setDraft(null);
        playbackEngine.previewSend(channelId, effectId, amount);
      }}
    />
  );
}

/** How much goes from tracks into shared effects, seen from either end. */
export function SendsCard({
  title,
  sends,
  dispatch,
}: {
  title: string;
  sends: readonly Send[];
  dispatch: (action: StoreAction) => void;
}) {
  return (
    <section className="editor-device" aria-label={title} data-device-type="sends">
      <header className="editor-device-header">
        <h2>{title}</h2>
      </header>
      <div className="editor-device-params">
        {sends.map((send) => (
          <SendSlider
            key={`${send.channelId}:${send.effectId}`}
            send={send}
            dispatch={dispatch}
          />
        ))}
      </div>
    </section>
  );
}
