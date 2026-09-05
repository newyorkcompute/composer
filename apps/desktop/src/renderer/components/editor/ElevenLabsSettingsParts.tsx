"use client";

import { CheckCircle2, KeyRound, Loader2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ElevenLabsSettingsStatus } from "../../../shared/elevenlabs-settings";
import {
  elevenLabsStatusLabel,
  type ElevenLabsSettingsFeedback,
} from "./elevenlabs-settings-ui";

export function ElevenLabsSettingsHeader({
  status,
}: {
  status: ElevenLabsSettingsStatus | null;
}) {
  return (
    <div className="flex items-start gap-3">
      <div className="mt-0.5 rounded-md border border-border bg-(--surface-control) p-2 text-muted-foreground">
        <KeyRound size={16} aria-hidden />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2
            id="elevenlabs-settings-title"
            className="text-sm font-medium"
          >
            ElevenLabs Music
          </h2>
          <Badge variant={status?.configured ? "secondary" : "outline"}>
            {elevenLabsStatusLabel(status)}
          </Badge>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          Your key is encrypted by the operating system and is never saved in
          a Composer project.
        </p>
      </div>
    </div>
  );
}

export function ElevenLabsApiKeyField({
  apiKey,
  status,
  busy,
  onApiKeyChange,
  onSubmit,
}: {
  apiKey: string;
  status: ElevenLabsSettingsStatus | null;
  busy: boolean;
  onApiKeyChange: (value: string) => void;
  onSubmit: () => void;
}) {
  return (
    <>
      <label htmlFor="elevenlabs-api-key" className="mt-4 block text-xs font-medium">
        API key
      </label>
      <Input
        id="elevenlabs-api-key"
        type="password"
        value={apiKey}
        onChange={(event) => onApiKeyChange(event.target.value)}
        placeholder={
          status?.configured
            ? "Enter a new key to replace the current key"
            : "Paste your ElevenLabs API key"
        }
        autoComplete="off"
        spellCheck={false}
        disabled={busy || status?.secureStorageAvailable === false}
        className="mt-2 font-mono"
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            onSubmit();
          }
        }}
      />
      {status?.secureStorageAvailable === false && (
        <p className="mt-2 text-xs text-(--red)">
          Secure operating-system storage is unavailable. Composer will not save
          the key as plaintext.
        </p>
      )}
    </>
  );
}

export function ElevenLabsSettingsFeedbackBanner({
  feedback,
}: {
  feedback: ElevenLabsSettingsFeedback | null;
}) {
  if (!feedback) {
    return null;
  }

  return (
    <div
      className={
        feedback.tone === "success"
          ? "mt-3 flex items-start gap-2 text-xs text-(--green)"
          : "mt-3 text-xs text-(--red)"
      }
      role="status"
    >
      {feedback.tone === "success" && (
        <CheckCircle2 size={14} className="mt-px shrink-0" aria-hidden />
      )}
      <span>{feedback.message}</span>
    </div>
  );
}

export function ElevenLabsSettingsActions({
  status,
  busy,
  isSaving,
  isTesting,
  isRemoving,
  canSave,
  onSave,
  onTest,
  onRemove,
}: {
  status: ElevenLabsSettingsStatus | null;
  busy: boolean;
  isSaving: boolean;
  isTesting: boolean;
  isRemoving: boolean;
  canSave: boolean;
  onSave: () => void;
  onTest: () => void;
  onRemove: () => void;
}) {
  return (
    <>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          onClick={onSave}
          disabled={busy || !canSave}
        >
          {isSaving && <Loader2 className="animate-spin" />}
          Save key
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onTest}
          disabled={busy || !status?.configured}
        >
          {isTesting && <Loader2 className="animate-spin" />}
          Test with 3s generation
        </Button>
        {status?.source === "stored" && (
          <Button
            type="button"
            variant="destructive"
            size="sm"
            className="ml-auto"
            onClick={onRemove}
            disabled={busy}
          >
            {isRemoving && <Loader2 className="animate-spin" />}
            Remove key
          </Button>
        )}
      </div>
      <p className="mt-3 text-[0.6875rem] text-muted-foreground">
        The connection test generates and discards three seconds of music, which
        uses a small amount of ElevenLabs quota.
      </p>
    </>
  );
}
