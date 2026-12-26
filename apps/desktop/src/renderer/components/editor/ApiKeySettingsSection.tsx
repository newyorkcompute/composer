"use client";

import { CheckCircle2, Loader2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { Button } from "@composer/ui/components/button";
import { Input } from "@composer/ui/components/input";
import type {
  ApiKeyConnectionTestResult,
  ApiKeySettingsStatus,
} from "../../../shared/api-key-settings";
import { SettingsDisclosure } from "./SettingsParts";

interface ApiKeySettingsSectionProps {
  /** Prefixes the ids of the elements inside. */
  id: string;
  title: string;
  /** The service in messages, such as "Gemini". */
  serviceName: string;
  description: string;
  testLabel?: string;
  /** Small print below the buttons. */
  note: string;
  api: {
    /** Must not change between renders, or the status loads again. */
    get: () => Promise<ApiKeySettingsStatus>;
    set: (apiKey: string) => Promise<ApiKeySettingsStatus>;
    remove: () => Promise<ApiKeySettingsStatus>;
    test: () => Promise<ApiKeyConnectionTestResult>;
  };
  /** More fields, which `api.set` saves with the key. */
  children?: ReactNode;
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
  if (status.configurationError) return "Needs attention";
  if (status.source === "stored") return "Key saved";
  if (status.source === "environment") return "Using .env";
  return "No key";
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
          ? "mt-3 flex items-start gap-2 text-xs text-success"
          : "mt-3 text-xs text-danger"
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

/** Settings of a service that needs an API key. */
export function ApiKeySettingsSection({
  id,
  title,
  serviceName,
  description,
  testLabel = "Test connection",
  note,
  api,
  children,
  onKeyChange,
}: ApiKeySettingsSectionProps) {
  const [status, setStatus] = useState<ApiKeySettingsStatus | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [running, setRunning] = useState<Action | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const { get } = api;
  useEffect(() => {
    void get()
      .then(setStatus)
      .catch((error: unknown) => {
        setFeedback(failure(error, `Could not load ${serviceName} settings.`));
      });
  }, [get, serviceName]);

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
    <SettingsDisclosure
      titleId={`${id}-settings-title`}
      title={title}
      description={description}
      status={statusLabel(status)}
      isActive={status?.configured ?? false}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          saveApiKey();
        }}
      >
        <fieldset disabled={busy}>
          <label htmlFor={`${id}-api-key`} className="block text-xs font-medium">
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
            disabled={storageUnavailable}
            mono
            className="mt-2"
          />
          {storageUnavailable && (
            <p className="mt-2 text-xs text-danger">
              Secure operating-system storage is unavailable. Composer will not
              save the key as plaintext.
            </p>
          )}
          {status?.configurationError && (
            <p className="mt-2 text-xs text-danger">{status.configurationError}</p>
          )}
          {children}

          {feedback && <FeedbackLine feedback={feedback} />}

          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={!canSave}>
              {running === "save" && <Loader2 className="animate-spin" />}
              Save key
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={testConnection}
              disabled={!status?.configured}
            >
              {running === "test" && <Loader2 className="animate-spin" />}
              {testLabel}
            </Button>
            {status?.source === "stored" && (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                className="ml-auto"
                onClick={removeApiKey}
              >
                {running === "remove" && <Loader2 className="animate-spin" />}
                Remove key
              </Button>
            )}
          </div>
        </fieldset>
      </form>
      <p className="mt-3 text-caption text-muted-foreground">{note}</p>
    </SettingsDisclosure>
  );
}
