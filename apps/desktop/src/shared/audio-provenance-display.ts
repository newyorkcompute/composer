import { formatBarsLabel } from "@composer/song/format-bars";
import type { AudioGenerationMetadata } from "@composer/song/music-generation-provenance";

export const ELEVENLABS_RIGHTS_NOTICE_TEXT =
  "Usage rights depend on your ElevenLabs plan and terms; Composer does not grant additional rights.";

export const LYRIA_RIGHTS_NOTICE_TEXT =
  "Lyria outputs include SynthID watermarking and C2PA metadata. Usage rights depend on Google Gemini API terms; Composer does not grant additional rights.";

const RIGHTS_NOTICE_TEXTS: Record<
  Exclude<AudioGenerationMetadata["provider"], "elevenlabs">,
  string
> = {
  lyria: LYRIA_RIGHTS_NOTICE_TEXT,
  acemusic:
    "Usage rights depend on ACE Music's API terms; Composer does not grant additional rights.",
  mureka:
    "Usage rights depend on Mureka's API terms; Composer does not grant additional rights.",
  codex:
    "Usage rights depend on OpenAI's terms of use; Composer does not grant additional rights.",
};

export interface AudioProvenanceDisplayRow {
  label: string;
  value: string;
}

export interface AudioProvenanceDisplay {
  rows: AudioProvenanceDisplayRow[];
  rightsText: string;
  exportData: AudioGenerationMetadata;
}

function formatGeneratedTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function buildAudioProvenanceDisplay(
  metadata: AudioGenerationMetadata,
): AudioProvenanceDisplay {
  if (metadata.provider !== "elevenlabs") {
    const rows: AudioProvenanceDisplayRow[] = [
      { label: "User prompt", value: metadata.prompt },
    ];
    if (
      metadata.providerPrompt &&
      metadata.providerPrompt.trim() !== metadata.prompt.trim()
    ) {
      rows.push({
        label: "Provider prompt",
        value: metadata.providerPrompt,
      });
    }
    rows.push(
      {
        label: "Model / output",
        value: `${metadata.modelId} · ${metadata.outputFormat}`,
      },
      {
        label: "Generated",
        value: formatGeneratedTimestamp(metadata.generatedAt),
      },
      {
        label: "Requested duration",
        value: `${Math.round(metadata.musicLengthMs / 1000)}s · ${formatBarsLabel(metadata.barRange)}`,
      },
    );
    if (metadata.providerSongId) {
      rows.push({
        label: "Provider song ID",
        value: metadata.providerSongId,
      });
    }
    return {
      rows,
      rightsText: RIGHTS_NOTICE_TEXTS[metadata.provider],
      exportData: metadata,
    };
  }

  const rows: AudioProvenanceDisplayRow[] = [
    { label: "User prompt", value: metadata.prompt },
  ];

  if (
    metadata.providerPrompt &&
    metadata.providerPrompt.trim() !== metadata.prompt.trim()
  ) {
    rows.push({
      label: "Provider prompt",
      value: metadata.providerPrompt,
    });
  }

  rows.push(
    {
      label: "Model / output",
      value: `${metadata.modelId} · ${metadata.outputFormat}`,
    },
    {
      label: "Generated",
      value: formatGeneratedTimestamp(metadata.generatedAt),
    },
    {
      label: "Requested duration",
      value: `${Math.round(metadata.musicLengthMs / 1000)}s · ${formatBarsLabel(metadata.barRange)}`,
    },
  );

  if (metadata.submittedCompositionPlan) {
    rows.push({
      label: "Plan sections",
      value: String(metadata.submittedCompositionPlan.chunks.length),
    });
  }

  if (metadata.providerCompositionPlan) {
    rows.push({
      label: "Provider plan sections",
      value: String(metadata.providerCompositionPlan.chunks.length),
    });
  }

  if (metadata.songMetadata?.title) {
    rows.push({
      label: "Song title",
      value: metadata.songMetadata.title,
    });
  }

  if (metadata.songMetadata?.genres && metadata.songMetadata.genres.length > 0) {
    rows.push({
      label: "Genres",
      value: metadata.songMetadata.genres.join(", "),
    });
  }

  if (
    metadata.songMetadata?.languages &&
    metadata.songMetadata.languages.length > 0
  ) {
    rows.push({
      label: "Languages",
      value: metadata.songMetadata.languages.join(", "),
    });
  }

  if (metadata.songMetadata?.explicit !== undefined) {
    rows.push({
      label: "Explicit",
      value: metadata.songMetadata.explicit ? "Yes" : "No",
    });
  }

  if (metadata.wordTimestamps && metadata.wordTimestamps.length > 0) {
    rows.push({
      label: "Word timestamps",
      value: String(metadata.wordTimestamps.length),
    });
  }

  if (metadata.providerRequestId) {
    rows.push({
      label: "Provider request ID",
      value: metadata.providerRequestId,
    });
  }

  if (metadata.providerTraceId) {
    rows.push({
      label: "Provider trace ID",
      value: metadata.providerTraceId,
    });
  }

  if (metadata.providerSongId) {
    rows.push({
      label: "Provider song ID",
      value: metadata.providerSongId,
    });
  }

  if (metadata.providerSongIdConflict) {
    rows.push({
      label: "Song ID note",
      value: metadata.streamProviderSongId
        ? `Header song ID differs from stream ID (${metadata.streamProviderSongId})`
        : "Header song ID differs from stream ID",
    });
  }

  if (metadata.clientRequestId) {
    rows.push({
      label: "Client request ID",
      value: metadata.clientRequestId,
    });
  }

  if (metadata.finetuneId) {
    rows.push({
      label: "Sound profile",
      value:
        metadata.finetuneStrength !== undefined
          ? `${metadata.finetuneId} · strength ${metadata.finetuneStrength.toFixed(2)}`
          : metadata.finetuneId,
    });
  }

  return {
    rows,
    rightsText: ELEVENLABS_RIGHTS_NOTICE_TEXT,
    exportData: metadata,
  };
}
