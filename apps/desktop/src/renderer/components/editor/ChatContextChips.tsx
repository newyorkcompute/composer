"use client";

import { X } from "lucide-react";

import { formatBarsLabel } from "@composer/song/format-bars";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AgentContextRef } from "../../../shared/agent-chat";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { AudioInpaintTarget } from "@/lib/music/audio-inpaint-preview";
import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import type { AudioStemSeparationTarget } from "@/lib/music/audio-stem-separation-preview";
import { chatContextRefKey, formatContextRefLabel } from "@/lib/agent/chat-context-refs";
import { findTrackHeaderAccentColor } from "@/lib/editor/track-accent-color";
import type { Track } from "@composer/song";

function contextChipMediaKind(
  ref: AgentContextRef,
): "midi" | "audio" | null {
  if (ref.kind === "midiClip") return "midi";
  if (ref.kind === "audioClip") return "audio";
  if (ref.kind === "track") return ref.trackKind;
  return null;
}

function RemovableChip({
  label,
  clearLabel,
  mediaKind = "audio",
  accent,
  onClear,
}: {
  label: string;
  clearLabel: string;
  mediaKind?: "midi" | "audio" | null;
  accent?: string;
  onClear: () => void;
}) {
  return (
    <Badge
      variant="outline"
      composer
      removable
      data-context-kind={mediaKind ?? undefined}
      style={accent ? { "--track-accent": accent } : undefined}
    >
      <span>{label}</span>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        className="size-4 shrink-0"
        onClick={onClear}
        aria-label={clearLabel}
      >
        <X size={10} />
      </Button>
    </Badge>
  );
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
        const label = formatContextRefLabel(ref);
        return (
          <RemovableChip
            key={chatContextRefKey(ref)}
            label={label}
            clearLabel={`Remove ${label} from context`}
            mediaKind={contextChipMediaKind(ref)}
            accent={findTrackHeaderAccentColor(
              "trackId" in ref ? ref.trackId : undefined,
              tracks,
            )}
            onClear={() => onDismissContextRef(ref)}
          />
        );
      })}
      {audioInpaintTarget && (
        <RemovableChip
          label={`Inpaint selection · ${formatBarsLabel(audioInpaintTarget.barRange)}`}
          clearLabel="Clear inpaint selection context"
          onClear={onAudioInpaintTargetClear}
        />
      )}
      {audioReferenceConditioningTarget && (
        <RemovableChip
          label={`Audio reference · ${referenceConditioningClipName ?? "selected clip"} · ${formatBarsLabel(audioReferenceConditioningTarget.barRange)}`}
          clearLabel="Clear audio reference conditioning context"
          onClear={onAudioReferenceConditioningTargetClear}
        />
      )}
      {audioStemSeparationTarget && (
        <RemovableChip
          label={`Separate stems · ${stemSeparationClipName ?? "selected clip"}`}
          clearLabel="Clear stem separation target"
          onClear={onAudioStemSeparationTargetClear}
        />
      )}
      {audioTarget && audioTrack && (
        <RemovableChip
          label={`Audio → ${audioTrack.name} · ${formatBarsLabel(audioTarget.barRange)}`}
          clearLabel="Clear audio generation target"
          accent={findTrackHeaderAccentColor(audioTrack.id, tracks)}
          onClear={onAudioTargetClear}
        />
      )}
    </div>
  );
}
