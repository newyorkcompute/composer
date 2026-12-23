"use client";

import { X } from "lucide-react";

import { formatBarsLabel } from "@composer/desktop/shared/format-bars";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AgentContextRef } from "../../../shared/agent-chat";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { AudioInpaintTarget } from "@/lib/music/audio-inpaint-preview";
import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import type { AudioStemSeparationTarget } from "@/lib/music/audio-stem-separation-preview";
import { chatContextRefKey, formatContextRefLabel } from "@/lib/agent/chat-context-refs";
import { findTrackHeaderAccentColor } from "@/lib/editor/track-accent-color";
import type { Track } from "@/lib/project";
import { InpaintContextChip } from "./InpaintContextChip";
import { ReferenceConditioningContextChip } from "./ReferenceConditioningContextChip";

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
  /** The project's tracks, for coloring each chip like its track. */
  tracks: readonly Track[];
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
  tracks,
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
        <Badge variant="secondary" composer>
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
            composer
            removable
            data-context-kind={mediaKind ?? undefined}
            style={{
              "--track-accent": findTrackHeaderAccentColor(
                "trackId" in ref ? ref.trackId : undefined,
                tracks,
              ),
            }}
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
          composer
          removable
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
          composer
          removable
          data-context-kind="audio"
          style={{ "--track-accent": findTrackHeaderAccentColor(audioTrack.id, tracks) }}
        >
          <span>
            Audio → {audioTrack.name} ·{" "}
            {formatBarsLabel(audioTarget.barRange)}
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
