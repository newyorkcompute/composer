"use client";

import { useCallback, useEffect, useState } from "react";
import { Server } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  cursorMcpClientConfig,
  type McpServerStatus,
} from "../../../shared/mcp";

function mcpStatusLabel(status: McpServerStatus | null): string {
  if (!status) return "Loading";
  return status.running ? "Listening" : "Stopped";
}

export function McpSettingsSection() {
  const [status, setStatus] = useState<McpServerStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    let cancelled = false;
    void window.composer.mcp
      .status()
      .then((next) => {
        if (!cancelled) setStatus(next);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setLoadError(
          error instanceof Error
            ? error.message
            : "Could not read the local MCP server.",
        );
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const config = status ? cursorMcpClientConfig(status.url) : "";

  const copyConfig = useCallback(async () => {
    if (!status?.running || !config) return;
    try {
      await navigator.clipboard.writeText(config);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  }, [config, status?.running]);

  return (
    <section
      className="rounded-lg border border-border bg-black/15 p-4"
      aria-labelledby="mcp-settings-title"
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 rounded-md border border-border bg-(--surface-control) p-2 text-muted-foreground">
          <Server size={16} aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="mcp-settings-title" className="text-sm font-medium">
              Local MCP
            </h2>
            <Badge variant={status?.running ? "secondary" : "outline"}>
              {mcpStatusLabel(status)}
            </Badge>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            External clients can control the open project with the same editor
            tools as Composer chat. Connect to the localhost URL. The server
            does not expose model API keys.
          </p>
        </div>
      </div>

      {loadError ? (
        <p role="alert" className="mt-4 text-xs text-destructive">
          {loadError}
        </p>
      ) : null}

      {status ? (
        <div className="mt-4">
          <p className="text-xs font-medium">
            Endpoint{" "}
            <span className="font-mono font-normal text-muted-foreground">
              {status.url ?? "Not listening"}
            </span>
          </p>
          <label
            htmlFor="mcp-client-config"
            className="mt-3 block text-xs font-medium"
          >
            Client configuration
          </label>
          <textarea
            id="mcp-client-config"
            readOnly
            rows={6}
            spellCheck={false}
            value={config}
            className="mt-2 w-full resize-none rounded-md border border-border bg-black/20 p-3 font-mono text-xs leading-relaxed text-foreground"
          />
          <div className="mt-3 flex items-center gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!status.running}
              onClick={() => {
                void copyConfig();
              }}
            >
              {copyState === "copied" ? "Copied" : "Copy configuration"}
            </Button>
            {copyState === "failed" ? (
              <p role="alert" className="text-xs text-destructive">
                Could not copy the configuration.
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
