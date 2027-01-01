"use client";

import { useEffect, useState } from "react";

import { Button } from "@composer/ui/components/button";
import { Switch } from "@composer/ui/components/switch";
import { Textarea } from "@composer/ui/components/textarea";
import { cursorMcpClientConfig, type OtherAppsStatus } from "../../../shared/mcp";
import { SettingsError, SettingsGroup, SettingsRow } from "./SettingsParts";

export function McpSettingsSection() {
  const [status, setStatus] = useState<OtherAppsStatus | null>(null);
  const [isSaved, setIsSaved] = useState(true);

  useEffect(() => {
    void window.composer.mcp.status().then(setStatus);
  }, []);

  if (!status) return null;

  const change = async (isAllowed: boolean) => {
    setIsSaved(
      await window.composer.mcp.setAllowed(isAllowed).then(
        () => true,
        () => false,
      ),
    );
    setStatus(await window.composer.mcp.status());
  };

  return (
    <SettingsGroup>
      <SettingsRow
        titleId="mcp-settings-title"
        title="Let other apps use the open song"
        description="Any app on this computer, such as Cursor, can then read and change it with the same tools as the chat, including ones that cost money. They never see your API keys."
        control={
          <Switch
            checked={status.isAllowed}
            aria-labelledby="mcp-settings-title"
            onCheckedChange={(isAllowed) => void change(isAllowed)}
          />
        }
      >
        {status.url && <p className="mt-2 font-mono text-xs">{status.url}</p>}
        {status.isAllowed && !status.url && (
          <SettingsError>Other apps can’t connect right now. Turn this off and on to try again.</SettingsError>
        )}
        {!isSaved && (
          <SettingsError>
            Could not save this choice, so it lasts only until you close Composer. Change it again to retry.
          </SettingsError>
        )}
      </SettingsRow>
      {status.url && <ClientConfiguration url={status.url} />}
    </SettingsGroup>
  );
}

function ClientConfiguration({ url }: { url: string }) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const config = cursorMcpClientConfig(url);

  const copyConfig = () =>
    navigator.clipboard.writeText(config).then(
      () => setCopyState("copied"),
      () => setCopyState("failed"),
    );

  return (
    <SettingsRow
      titleId="mcp-client-config-title"
      title="Client configuration"
      description="Paste this into the settings of the app you want to connect."
      control={
        <Button type="button" variant="outline" size="sm" onClick={() => void copyConfig()}>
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
      {copyState === "failed" && <SettingsError>Could not copy the configuration.</SettingsError>}
    </SettingsRow>
  );
}
