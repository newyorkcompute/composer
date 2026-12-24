"use client";

import { CheckCircle2, KeyRound, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type {
  ApiKeyConnectionTestResult,
  ApiKeySettingsStatus,
} from "../../../shared/api-key-settings";

interface ApiKeySettingsSectionProps {
  /** Prefixes the ids of the elements inside. */
  id: string;
  title: string;
  /** The service in messages, such as "Gemini". */
  serviceName: string;
  description: string;
  testDescription: string;
  /** Must not change between renders. */
  api: {
    get(): Promise<ApiKeySettingsStatus>;
    set(apiKey: string): Promise<ApiKeySettingsStatus>;
    remove(): Promise<ApiKeySettingsStatus>;
    test(): Promise<ApiKeyConnectionTestResult>;
  };
  /** The key was saved or removed. */
  onKeyChange?: () => void;
}

type Action = "save" | "test" | "remove";

interface Feedback {
  tone: "success" | "error";
  message: string;
}

function statusLabel(status: ApiKeySettingsStatus | null): string {
  if (!status) return "Checking…";
  if (status.source === "stored") return "Saved securely";
  if (status.source === "environment") return "Using .env";
  return "Not configured";
}

function failure(error: unknown, fallbackMessage: string): Feedback {
  return {
    tone: "error",
    message: error instanceof Error ? error.message : fallbackMessage,
  };
}

function FeedbackLine({ feedback: { tone, message } }: { feedback: Feedback }) {
  const succeeded = tone === "success";
  return (
    <div
      className={
        succeeded
          ? "mt-3 flex items-start gap-2 text-xs text-(--green)"
          : "mt-3 text-xs text-(--red)"
      }
      role="status"
    >
      {succeeded && (
        <CheckCircle2 size={14} className="mt-px shrink-0" aria-hidden />
      )}
      <span>{message}</span>
    </div>
  );
}

/** Settings of a service that needs nothing but an API key. */
export function ApiKeySettingsSection({
  id,
  title,
  serviceName,
  description,
  testDescription,
  api,
  onKeyChange,
}: ApiKeySettingsSectionProps) {
  const [status, setStatus] = useState<ApiKeySettingsStatus | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [running, setRunning] = useState<Action | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  useEffect(() => {
    void api
      .get()
      .then(setStatus)
      .catch((error: unknown) => {
        setFeedback(failure(error, `Could not load ${serviceName} settings.`));
      });
  }, [api, serviceName]);

  const busy = running !== null;
  const storageUnavailable = status?.secureStorageAvailable === false;
  const canSave = !busy && !storageUnavailable && apiKey.trim() !== "";

  /** Runs one action at a time. `work` returns the message for when it succeeds. */
  const run = async (
    action: Action,
    work: () => Promise<string>,
    fallbackMessage: string,
  ) => {
    setRunning(action);
    setFeedback(null);
    try {
      setFeedback({ tone: "success", message: await work() });
    } catch (error) {
      setFeedback(failure(error, fallbackMessage));
    } finally {
      setRunning(null);
    }
  };

  const applyKeyChange = (nextStatus: ApiKeySettingsStatus) => {
    setStatus(nextStatus);
    setApiKey("");
    onKeyChange?.();
  };

  const saveApiKey = () => {
    if (!canSave) return;
    void run(
      "save",
      async () => {
        applyKeyChange(await api.set(apiKey.trim()));
        return "API key saved in encrypted local storage.";
      },
      "Could not save API key.",
    );
  };

  const testConnection = () =>
    void run(
      "test",
      async () => {
        await api.test();
        return `${serviceName} API connection succeeded.`;
      },
      `${serviceName} connection test failed.`,
    );

  const removeApiKey = () =>
    void run(
      "remove",
      async () => {
        const nextStatus = await api.remove();
        applyKeyChange(nextStatus);
        return nextStatus.source === "environment"
          ? "Saved key removed. Composer is using the development .env key."
          : "Saved API key removed.";
      },
      "Could not remove API key.",
    );

  return (
    <section
      className="rounded-lg border border-border bg-black/15 p-4"
      aria-labelledby={`${id}-settings-title`}
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 rounded-md border border-border bg-(--surface-control) p-2 text-muted-foreground">
          <KeyRound size={16} aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={`${id}-settings-title`} className="text-sm font-medium">
              {title}
            </h2>
            <Badge variant={status?.configured ? "secondary" : "outline"}>
              {statusLabel(status)}
            </Badge>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {description} Your key is encrypted by the operating system and is
            never saved in a Composer project.
          </p>
        </div>
      </div>

      <label htmlFor={`${id}-api-key`} className="mt-4 block text-xs font-medium">
        API key
      </label>
      <Input
        id={`${id}-api-key`}
        type="password"
        value={apiKey}
        onChange={(event) => setApiKey(event.target.value)}
        placeholder={
          status?.configured
            ? "Enter a new key to replace the current key"
            : `Paste your ${serviceName} API key`
        }
        autoComplete="off"
        spellCheck={false}
        disabled={busy || storageUnavailable}
        mono
        className="mt-2"
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            saveApiKey();
          }
        }}
      />
      {storageUnavailable && (
        <p className="mt-2 text-xs text-(--red)">
          Secure operating-system storage is unavailable. Composer will not save
          the key as plaintext.
        </p>
      )}

      {feedback && <FeedbackLine feedback={feedback} />}

      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          onClick={saveApiKey}
          disabled={!canSave}
        >
          {running === "save" && <Loader2 className="animate-spin" />}
          Save key
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={testConnection}
          disabled={busy || !status?.configured}
        >
          {running === "test" && <Loader2 className="animate-spin" />}
          Test connection
        </Button>
        {status?.source === "stored" && (
          <Button
            type="button"
            variant="destructive"
            size="sm"
            className="ml-auto"
            onClick={removeApiKey}
            disabled={busy}
          >
            {running === "remove" && <Loader2 className="animate-spin" />}
            Remove key
          </Button>
        )}
      </div>
      <p className="mt-3 text-caption text-muted-foreground">
        {testDescription}
      </p>
    </section>
  );
}
