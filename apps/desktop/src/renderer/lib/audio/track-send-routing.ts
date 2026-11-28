import * as Tone from "tone";
import type { Track, TrackSend } from "@/lib/project";
import { trackHasSends } from "@/lib/project";
import { trackSendsPlaybackSignature } from "@composer/desktop/shared/track-sends";

export type PlaybackSendNode = {
  sendId: string;
  destTrackId: string;
  preFader: boolean;
  gain: Tone.Gain;
};

export type TrackSendTapPoints = {
  /** Post-insert / pre-pan-fader tap for pre-fader sends. */
  preFader: Tone.ToneAudioNode;
  /** Post-fader tap for post-fader sends and sidechain keys. */
  postFader: Tone.ToneAudioNode;
};

export function sendsSignatureForTrack(track: Track): string {
  if (!trackHasSends(track)) return "";
  return trackSendsPlaybackSignature(track.sends);
}

/**
 * Rebuild send gain nodes for a source track so each send feeds the matching aux input.
 * Disposes previous send nodes. Safe when `sends` is empty.
 */
export function syncTrackSendNodes(input: {
  sends: readonly TrackSend[];
  existing: Map<string, PlaybackSendNode>;
  taps: TrackSendTapPoints;
  resolveAuxInput: (destTrackId: string) => Tone.ToneAudioNode | null;
}): Map<string, PlaybackSendNode> {
  const next = new Map<string, PlaybackSendNode>();
  const keepIds = new Set(input.sends.map((send) => send.id));

  for (const [sendId, node] of input.existing) {
    if (keepIds.has(sendId)) continue;
    disposeSendNode(node);
    input.existing.delete(sendId);
  }

  for (const send of input.sends) {
    const auxInput = input.resolveAuxInput(send.destTrackId);
    let node = input.existing.get(send.id);
    const needsRebuild =
      !node ||
      node.destTrackId !== send.destTrackId ||
      node.preFader !== send.preFader;

    if (needsRebuild) {
      if (node) disposeSendNode(node);
      const created: PlaybackSendNode = {
        sendId: send.id,
        destTrackId: send.destTrackId,
        preFader: send.preFader,
        gain: new Tone.Gain(0),
      };
      const tap = send.preFader ? input.taps.preFader : input.taps.postFader;
      tap.connect(created.gain);
      if (auxInput) {
        created.gain.connect(auxInput);
      }
      node = created;
    }

    if (!node) continue;

    const linear = send.muted ? 0 : send.gain;
    node.gain.gain.value = linear;
    next.set(send.id, node);
  }

  return next;
}

export function disposeSendNode(node: PlaybackSendNode): void {
  try {
    node.gain.disconnect();
  } catch {
    // Already disconnected.
  }
  node.gain.dispose();
}

export function disposeAllSendNodes(nodes: Map<string, PlaybackSendNode>): void {
  for (const node of nodes.values()) {
    disposeSendNode(node);
  }
  nodes.clear();
}
