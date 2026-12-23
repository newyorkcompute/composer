"use client";

import { CheckCircle2, KeyRound, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { refreshMusicProviderSelection } from "@/hooks/music-provider-selection";
import type { GeminiSettingsStatus } from "../../../shared/gemini-settings";
import {
  geminiStatusLabel,
  type GeminiSettingsFeedback,
} from "./gemini-settings-ui";

interface GeminiSettingsSectionProps {
  onKeyChange?: () => void;
}

export function GeminiSettingsSection({
  onKeyChange,
}: GeminiSettingsSectionProps) {
  const [status, setStatus] = useState<GeminiSettingsStatus | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [feedback, setFeedback] = useState<GeminiSettingsFeedback | null>(null);

  useEffect(() => {
    void window.composer.settings
      .getGemini()
      .then((nextStatus) => {
        setStatus(nextStatus);
        void refreshMusicProviderSelection();
      })
      .catch((error: unknown) => {
        setFeedback({
          tone: "error",
          message:
            error instanceof Error
              ? error.message
              : "Could not load Gemini settings.",
        });
      });
  }, []);

  const busy = isSaving || isTesting || isRemoving;

  const saveApiKey = async () => {
    const trimmed = apiKey.trim();
    if (!trimmed || busy) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      const nextStatus = await window.composer.settings.setGemini(trimmed);
      setStatus(nextStatus);
      setApiKey("");
      void refreshMusicProviderSelection();
      onKeyChange?.();
      setFeedback({
        tone: "success",
        message: "API key saved in encrypted local storage.",
      });
    } catch (error) {
      setFeedback({
        tone: "error",
        message:
          error instanceof Error ? error.message : "Could not save API key.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const testConnection = async () => {
    if (!status?.configured || busy) return;
    setIsTesting(true);
    setFeedback(null);
    try {
      await window.composer.settings.testGemini();
      setFeedback({
        tone: "success",
        message: "Gemini API connection succeeded.",
      });
    } catch (error) {
      setFeedback({
        tone: "error",
        message:
          error instanceof Error
            ? error.message
            : "Gemini connection test failed.",
      });
    } finally {
      setIsTesting(false);
    }
  };

  const removeApiKey = async () => {
    if (status?.source !== "stored" || busy) return;
    setIsRemoving(true);
    setFeedback(null);
    try {
      const nextStatus = await window.composer.settings.removeGemini();
      setStatus(nextStatus);
      setApiKey("");
      void refreshMusicProviderSelection();
      onKeyChange?.();
      setFeedback({
        tone: "success",
        message:
          nextStatus.source === "environment"
            ? "Saved key removed. Composer is using the development .env key."
            : "Saved API key removed.",
      });
    } catch (error) {
      setFeedback({
        tone: "error",
        message:
          error instanceof Error
            ? error.message
            : "Could not remove API key.",
      });
    } finally {
      setIsRemoving(false);
    }
  };

  return (
    <section
      className="rounded-lg border border-border bg-black/15 p-4"
      aria-labelledby="gemini-settings-title"
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 rounded-md border border-border bg-(--surface-control) p-2 text-muted-foreground">
          <KeyRound size={16} aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="gemini-settings-title" className="text-sm font-medium">
              Google Gemini / Lyria
            </h2>
            <Badge variant={status?.configured ? "secondary" : "outline"}>
              {geminiStatusLabel(status)}
            </Badge>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Your key is encrypted by the operating system and is never saved in
            a Composer project. Lyria 4 and Gemini chat require a paid Gemini API
            key.
          </p>
        </div>
      </div>

      <label htmlFor="gemini-api-key" className="mt-4 block text-xs font-medium">
        API key
      </label>
      <Input
        id="gemini-api-key"
        type="password"
        value={apiKey}
        onChange={(event) => setApiKey(event.target.value)}
        placeholder={
          status?.configured
            ? "Enter a new key to replace the current key"
            : "Paste your Gemini API key"
        }
        autoComplete="off"
        spellCheck={false}
        disabled={busy || status?.secureStorageAvailable === false}
        mono
        className="mt-2"
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            void saveApiKey();
          }
        }}
      />
      {status?.secureStorageAvailable === false && (
        <p className="mt-2 text-xs text-(--red)">
          Secure operating-system storage is unavailable. Composer will not save
          the key as plaintext.
        </p>
      )}

      {feedback && (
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
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          onClick={() => void saveApiKey()}
          disabled={
            busy ||
            !apiKey.trim() ||
            status?.secureStorageAvailable === false
          }
        >
          {isSaving && <Loader2 className="animate-spin" />}
          Save key
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void testConnection()}
          disabled={busy || !status?.configured}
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
            onClick={() => void removeApiKey()}
            disabled={busy}
          >
            {isRemoving && <Loader2 className="animate-spin" />}
            Remove key
          </Button>
        )}
      </div>
      <p className="mt-3 text-caption text-muted-foreground">
        The connection test lists Gemini models and does not generate music.
      </p>
    </section>
  );
}
