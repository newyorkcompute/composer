"use client";

import { useDraftValue } from "@/hooks/useDraftValue";
import { audioEngine } from "@/lib/audio/audio-engine";
import type { StoreAction } from "@composer/song";
import { DeviceKnob } from "./DeviceKnob";

export type Send = {
  channelId: string;
  effectId: string;
  /** The other end: the effect on a track's panel, the track on an effect's. */
  label: string;
  amount: number;
};

const SEND_SCALE = { min: 0, max: 1, step: 0.01, default: 0, unit: "%" } as const;

/** How much of a channel goes into a shared effect. */
export function SendKnob({
  send: { channelId, effectId, label, amount },
  dispatch,
}: {
  send: Send;
  dispatch: (action: StoreAction) => void;
}) {
  const { value, setDraft, clearDraft } = useDraftValue(amount);
  return (
    <DeviceKnob
      spec={{ ...SEND_SCALE, label }}
      value={value}
      disabled={false}
      onBegin={clearDraft}
      onPreview={(next) => {
        setDraft(next);
        audioEngine.previewSend(channelId, effectId, next);
      }}
      onCommit={(next) => {
        clearDraft();
        if (next !== amount) dispatch({ type: "SET_SEND", channelId, effectId, amount: next });
      }}
      onCancel={() => {
        clearDraft();
        audioEngine.previewSend(channelId, effectId, amount);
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
          <SendKnob
            key={`${send.channelId}:${send.effectId}`}
            send={send}
            dispatch={dispatch}
          />
        ))}
      </div>
    </section>
  );
}
