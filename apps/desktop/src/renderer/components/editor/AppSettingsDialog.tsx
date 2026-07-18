"use client";

import { useEffect, useState } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { CheckCircle2, KeyRound, Loader2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ElevenLabsSettingsStatus } from "../../../shared/elevenlabs-settings";

interface AppSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type Feedback = {
  tone: "success" | "error";
  message: string;
};

function statusLabel(status: ElevenLabsSettingsStatus | null): string {
  if (!status) return "Checking…";
  if (status.source === "stored") return "Saved securely";
  if (status.source === "environment") return "Using .env";
  return "Not configured";
}

export function AppSettingsDialog({
  open,
  onOpenChange,
}: AppSettingsDialogProps) {
  const [status, setStatus] = useState<ElevenLabsSettingsStatus | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  useEffect(() => {
    if (!open) return;
    setApiKey("");
    setFeedback(null);
    setStatus(null);
    void window.composer.settings
      .getElevenLabs()
      .then(setStatus)
      .catch((error: unknown) => {
        setFeedback({
          tone: "error",
          message:
            error instanceof Error
              ? error.message
              : "Could not load ElevenLabs settings.",
        });
      });
  }, [open]);

  const busy = isSaving || isTesting || isRemoving;

  const saveApiKey = async () => {
    const trimmed = apiKey.trim();
    if (!trimmed || busy) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      const nextStatus =
        await window.composer.settings.setElevenLabs(trimmed);
      setStatus(nextStatus);
      setApiKey("");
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
      await window.composer.settings.testElevenLabs();
      setFeedback({
        tone: "success",
        message: "ElevenLabs Music generation succeeded.",
      });
    } catch (error) {
      setFeedback({
        tone: "error",
        message:
          error instanceof Error
            ? error.message
            : "ElevenLabs connection test failed.",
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
      const nextStatus =
        await window.composer.settings.removeElevenLabs();
      setStatus(nextStatus);
      setApiKey("");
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
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-60 bg-black/65 backdrop-blur-[2px]" />
        <DialogPrimitive.Content
          className="fixed left-1/2 top-1/2 z-60 w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border bg-(--surface-floating) text-foreground shadow-(--shadow-floating) outline-none"
          aria-describedby="app-settings-description"
        >
          <header className="flex items-center gap-3 border-b border-border px-5 py-4">
            <div>
              <DialogPrimitive.Title className="text-sm font-semibold">
                Settings
              </DialogPrimitive.Title>
              <DialogPrimitive.Description
                id="app-settings-description"
                className="mt-0.5 text-xs text-muted-foreground"
              >
                Configure local providers used by Composer.
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="ml-auto"
                aria-label="Close settings"
              >
                <X size={14} />
              </Button>
            </DialogPrimitive.Close>
          </header>

          <div className="p-5">
            <section
              className="rounded-lg border border-border bg-black/15 p-4"
              aria-labelledby="elevenlabs-settings-title"
            >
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
                    <Badge
                      variant={status?.configured ? "secondary" : "outline"}
                    >
                      {statusLabel(status)}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    Your key is encrypted by the operating system and is never
                    saved in a Composer project.
                  </p>
                </div>
              </div>

              <label
                htmlFor="elevenlabs-api-key"
                className="mt-4 block text-xs font-medium"
              >
                API key
              </label>
              <Input
                id="elevenlabs-api-key"
                type="password"
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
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
                    void saveApiKey();
                  }
                }}
              />

              {status?.secureStorageAvailable === false && (
                <p className="mt-2 text-xs text-(--red)">
                  Secure operating-system storage is unavailable. Composer will
                  not save the key as plaintext.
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
                    <CheckCircle2
                      size={14}
                      className="mt-px shrink-0"
                      aria-hidden
                    />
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
                  Test with 3s generation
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
              <p className="mt-3 text-[0.6875rem] text-muted-foreground">
                The connection test generates and discards three seconds of
                music, which uses a small amount of ElevenLabs quota.
              </p>
            </section>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
