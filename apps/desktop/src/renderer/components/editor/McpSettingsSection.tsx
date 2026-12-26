"use client";

import { useCallback, useEffect, useState } from "react";

import { Badge } from "@composer/ui/components/badge";
import { Button } from "@composer/ui/components/button";
import { Textarea } from "@composer/ui/components/textarea";
import {
  cursorMcpClientConfig,
  type McpServerStatus,
} from "../../../shared/mcp";
import { SettingsError, SettingsGroup, SettingsRow } from "./SettingsParts";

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
    <SettingsGroup>
      <SettingsRow
        titleId="mcp-settings-title"
        title="Local server"
        description="Apps such as Cursor can control the open project with the same tools as Composer chat. They never see your API keys."
        control={
          <Badge variant={status?.running ? "secondary" : "outline"}>
            {mcpStatusLabel(status)}
          </Badge>
        }
      >
        {status?.url && <p className="mt-2 font-mono text-xs">{status.url}</p>}
        {loadError && <SettingsError>{loadError}</SettingsError>}
      </SettingsRow>

      {status?.running && (
        <SettingsRow
          titleId="mcp-client-config-title"
          title="Client configuration"
          description="Paste this into the settings of the app you want to connect."
          control={
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void copyConfig()}
            >
              {copyState === "copied" ? "Copied" : "Copy configuration"}
            </Button>
          }
        >
          <Textarea
            aria-labelledby="mcp-client-config-title"
            readOnly
            spellCheck={false}
            value={config}
            mono
            className="mt-3"
          />
          {copyState === "failed" && (
            <SettingsError>Could not copy the configuration.</SettingsError>
          )}
        </SettingsRow>
      )}
    </SettingsGroup>
  );
}
