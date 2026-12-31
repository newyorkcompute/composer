"use client";

import type { Project, StoreAction } from "@composer/song";
import { ChannelFader, useChannelFader } from "./ChannelFader";

const MARKS_DB = [6, 0, -12, -24, -36, -48];

/** The end of a channel's devices: how loud it leaves. The same volume as in the track list. */
export function OutputCard({
  project,
  channelId,
  channelName,
  dispatch,
}: {
  project: Project;
  channelId: string;
  channelName: string;
  dispatch: (action: StoreAction) => void;
}) {
  const { fader } = useChannelFader(project, channelId, dispatch);
  return (
    <section className="editor-device" aria-label="Output" data-device-type="output">
      <header className="editor-device-header">
        <h2>Output</h2>
        <span className="editor-device-value" aria-hidden>
          {fader.text}
        </span>
      </header>
      <ChannelFader
        channelId={channelId}
        label={`${channelName} output volume`}
        fader={fader}
        marks={MARKS_DB}
      />
    </section>
  );
}
