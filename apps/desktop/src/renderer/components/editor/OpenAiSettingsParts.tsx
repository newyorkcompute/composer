"use client";

import { CheckCircle2, KeyRound, Loader2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DEFAULT_OPENAI_MODEL,
  type OpenAiSettingsStatus,
} from "../../../shared/openai-settings";
import {
  openAiStatusLabel,
  type OpenAiSettingsFeedback,
} from "./openai-settings-ui";

export function OpenAiSettingsHeader({
  status,
}: {
  status: OpenAiSettingsStatus | null;
}) {
  return (
    <div className="flex items-start gap-3">
      <div className="mt-0.5 rounded-md border border-border bg-(--surface-control) p-2 text-muted-foreground">
        <KeyRound size={16} aria-hidden />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="openai-settings-title" className="text-sm font-medium">
            OpenAI
          </h2>
          <Badge variant={status?.configured ? "secondary" : "outline"}>
            {openAiStatusLabel(status)}
          </Badge>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          For GPT models in chat. Listening to your audio still needs a Gemini
          key. Your key is encrypted by the operating system and is never saved
          in a Composer project.
        </p>
      </div>
    </div>
  );
}

export function OpenAiApiKeyField({
  apiKey,
  status,
  busy,
  onApiKeyChange,
  onSubmit,
}: {
  apiKey: string;
  status: OpenAiSettingsStatus | null;
  busy: boolean;
  onApiKeyChange: (value: string) => void;
  onSubmit: () => void;
}) {
  return (
    <>
      <label htmlFor="openai-api-key" className="mt-4 block text-xs font-medium">
        API key
      </label>
      <Input
        id="openai-api-key"
        type="password"
        value={apiKey}
        onChange={(event) => onApiKeyChange(event.target.value)}
        placeholder={
          status?.configured
            ? "Enter a new key to replace the current key"
            : "Paste your OpenAI API key"
        }
        autoComplete="off"
        spellCheck={false}
        disabled={busy || status?.secureStorageAvailable === false}
        mono
        className="mt-2"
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
      {status?.configurationError && (
        <p className="mt-2 text-xs text-(--red)">{status.configurationError}</p>
      )}
    </>
  );
}

export function OpenAiOptionalFields({
  baseURL,
  model,
  busy,
  onBaseUrlChange,
  onModelChange,
}: {
  baseURL: string;
  model: string;
  busy: boolean;
  onBaseUrlChange: (value: string) => void;
  onModelChange: (value: string) => void;
}) {
  return (
    <div className="mt-4 grid gap-4 sm:grid-cols-2">
      <div>
        <label htmlFor="openai-base-url" className="block text-xs font-medium">
          Base URL (optional)
        </label>
        <Input
          id="openai-base-url"
          value={baseURL}
          onChange={(event) => onBaseUrlChange(event.target.value)}
          placeholder="https://api.openai.com/v1"
          autoComplete="off"
          spellCheck={false}
          disabled={busy}
          mono
          textSize="sm"
          className="mt-2"
        />
      </div>
      <div>
        <label htmlFor="openai-model" className="block text-xs font-medium">
          Model (optional)
        </label>
        <Input
          id="openai-model"
          value={model}
          onChange={(event) => onModelChange(event.target.value)}
          placeholder={DEFAULT_OPENAI_MODEL}
          aria-describedby="openai-model-hint"
          autoComplete="off"
          spellCheck={false}
          disabled={busy}
          mono
          textSize="sm"
          className="mt-2"
        />
        <p
          id="openai-model-hint"
          className="mt-2 text-caption text-muted-foreground"
        >
          Listed first under OpenAI in the chat model picker.
        </p>
      </div>
    </div>
  );
}

export function OpenAiSettingsFeedbackBanner({
  feedback,
}: {
  feedback: OpenAiSettingsFeedback | null;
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
      aria-live="polite"
    >
      {feedback.tone === "success" && (
        <CheckCircle2 size={14} className="mt-px shrink-0" aria-hidden />
      )}
      <span>{feedback.message}</span>
    </div>
  );
}

export function OpenAiSettingsActions({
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
  status: OpenAiSettingsStatus | null;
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
          aria-busy={isSaving || undefined}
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
          aria-busy={isTesting || undefined}
        >
          {isTesting && <Loader2 className="animate-spin" />}
          Test connection
        </Button>
        {status?.source === "stored" && (
          <Button
            type="button"
            variant="destructive"
            size="sm"
            className="ml-auto"
            onClick={onRemove}
            disabled={busy}
            aria-busy={isRemoving || undefined}
          >
            {isRemoving && <Loader2 className="animate-spin" />}
            Remove key
          </Button>
        )}
      </div>
      <p className="mt-3 text-caption text-muted-foreground">
        Custom endpoints receive your API key. HTTP is allowed only for
        localhost loopback hosts; all other endpoints must use HTTPS.
      </p>
    </>
  );
}
