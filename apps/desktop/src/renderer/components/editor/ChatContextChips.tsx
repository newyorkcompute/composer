"use client";

import { X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AgentContextRef } from "../../../shared/agent-chat";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { AudioInpaintTarget } from "@/lib/music/audio-inpaint-preview";
import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import type { AudioStemSeparationTarget } from "@/lib/music/audio-stem-separation-preview";
import { chatContextRefKey } from "@/lib/agent/chat-context-refs";
import type { Track } from "@/lib/project";
import { InpaintContextChip } from "./InpaintContextChip";
import { ReferenceConditioningContextChip } from "./ReferenceConditioningContextChip";

function formatBarRange(startBar: number, endBar: number): string {
  return `Bars ${startBar + 1}–${endBar}`;
}

function formatContextRefLabel(ref: AgentContextRef): string {
  switch (ref.kind) {
    case "barRange":
      return formatBarRange(ref.startBar, ref.endBar);
    case "track":
      return ref.name;
    case "section":
      return ref.name;
    case "audioClip":
      return `Clip · ${ref.name}`;
    case "midiClip":
      return `MIDI · ${ref.name}`;
  }
}

function contextChipMediaKind(
  ref: AgentContextRef,
): "midi" | "audio" | null {
  if (ref.kind === "midiClip") return "midi";
  if (ref.kind === "audioClip") return "audio";
  if (ref.kind === "track") return ref.trackKind;
  return null;
}

interface ChatContextChipsProps {
  contextRefs: readonly AgentContextRef[];
  audioTarget: AudioGenerationTarget | null;
  audioInpaintTarget: AudioInpaintTarget | null | undefined;
  audioReferenceConditioningTarget?: AudioReferenceConditioningTarget | null;
  audioStemSeparationTarget: AudioStemSeparationTarget | null | undefined;
  audioTrack: Track | null | undefined;
  referenceConditioningClipName?: string | null;
  stemSeparationClipName?: string | null;
  onDismissContextRef: (ref: AgentContextRef) => void;
  onAudioTargetClear: () => void;
  onAudioInpaintTargetClear: () => void;
  onAudioReferenceConditioningTargetClear: () => void;
  onAudioStemSeparationTargetClear: () => void;
}

export function ChatContextChips({
  contextRefs,
  audioTarget,
  audioInpaintTarget,
  audioReferenceConditioningTarget,
  audioStemSeparationTarget,
  audioTrack,
  referenceConditioningClipName,
  stemSeparationClipName,
  onDismissContextRef,
  onAudioTargetClear,
  onAudioInpaintTargetClear,
  onAudioReferenceConditioningTargetClear,
  onAudioStemSeparationTargetClear,
}: ChatContextChipsProps) {
  return (
    <div className="editor-composer-scope-chips">
      {contextRefs.length === 0 &&
        !audioTarget &&
        !audioInpaintTarget &&
        !audioReferenceConditioningTarget &&
        !audioStemSeparationTarget && (
        <Badge variant="secondary" className="editor-composer-chip">
          Full project
        </Badge>
      )}
      {contextRefs.map((ref) => {
        const mediaKind = contextChipMediaKind(ref);
        const label = formatContextRefLabel(ref);
        return (
          <Badge
            key={chatContextRefKey(ref)}
            variant="outline"
            className="editor-composer-chip gap-1 pr-1"
            data-context-kind={mediaKind ?? undefined}
          >
            <span>{label}</span>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="size-4 shrink-0"
              onClick={() => onDismissContextRef(ref)}
              aria-label={`Remove ${label} from context`}
            >
              <X size={10} />
            </Button>
          </Badge>
        );
      })}
      {audioInpaintTarget && (
        <InpaintContextChip
          target={audioInpaintTarget}
          onClear={onAudioInpaintTargetClear}
        />
      )}
      {audioReferenceConditioningTarget && (
        <ReferenceConditioningContextChip
          target={audioReferenceConditioningTarget}
          clipName={referenceConditioningClipName}
          onClear={onAudioReferenceConditioningTargetClear}
        />
      )}
      {audioStemSeparationTarget && (
        <Badge
          variant="outline"
          className="editor-composer-chip gap-1 pr-1"
          data-context-kind="audio"
        >
          <span>
            Separate stems · {stemSeparationClipName ?? "selected clip"}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="size-4 shrink-0"
            onClick={onAudioStemSeparationTargetClear}
            aria-label="Clear stem separation target"
          >
            <X size={10} />
          </Button>
        </Badge>
      )}
      {audioTarget && audioTrack && (
        <Badge
          variant="outline"
          className="editor-composer-chip gap-1 pr-1"
          data-context-kind="audio"
        >
          <span>
            Audio → {audioTrack.name} ·{" "}
            {formatBarRange(
              audioTarget.barRange.startBar,
              audioTarget.barRange.endBar,
            )}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="size-4 shrink-0"
            onClick={onAudioTargetClear}
            aria-label="Clear audio generation target"
          >
            <X size={10} />
          </Button>
        </Badge>
      )}
    </div>
  );
}
