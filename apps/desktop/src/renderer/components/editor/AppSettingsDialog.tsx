"use client";

import { useState, type ReactNode } from "react";
import { Keyboard, KeyRound, Music2, Plug, SlidersHorizontal, Volume2, X } from "lucide-react";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@composer/ui/components/dialog";
import { Tabs, TabsList, TabsPanel, TabsTab, TabsTabIcon } from "@composer/ui/components/tabs";
import { useMusicProviderSelection } from "@/hooks/useMusicProviderSelection";
import { AccountSettingsSection } from "./AccountSettingsSection";
import { AceMusicSettingsSection } from "./AceMusicSettingsSection";
import { CodexSettingsSection } from "./CodexSettingsSection";
import { MurekaSettingsSection } from "./MurekaSettingsSection";
import { AnthropicSettingsSection } from "./AnthropicSettingsSection";
import { AppearanceSettingsSection } from "./AppearanceSettingsSection";
import { ElevenLabsSettingsSection } from "./ElevenLabsSettingsSection";
import { GeminiSettingsSection } from "./GeminiSettingsSection";
import { InterfaceSizeSettingsSection } from "./InterfaceSizeSettingsSection";
import { McpSettingsSection } from "./McpSettingsSection";
import { MusicProviderSettingsSection } from "./MusicProviderSettingsSection";
import { NativeEngineSettingsSection } from "./NativeEngineSettingsSection";
import { OpenAiSettingsSection } from "./OpenAiSettingsSection";
import { ProjectsFolderSettingsSection } from "./ProjectsFolderSettingsSection";
import { AudioSettingsSection } from "./AudioSettingsSection";
import { ReportsSettingsSection } from "./ReportsSettingsSection";
import { SettingsGroup } from "./SettingsParts";
import { ShortcutsSettingsSection } from "./ShortcutsSettingsSection";
import { SoundProfilesSection } from "./SoundProfilesSection";

const PAGES = [
  { id: "general", title: "General", Icon: SlidersHorizontal },
  { id: "shortcuts", title: "Shortcuts", Icon: Keyboard },
  { id: "keys", title: "API keys", Icon: KeyRound },
  { id: "music", title: "Music", Icon: Music2 },
  { id: "audio", title: "Audio", Icon: Volume2 },
  { id: "mcp", title: "MCP server", Icon: Plug },
] as const;

export type SettingsPageId = (typeof PAGES)[number]["id"];

function SettingsPage({
  id,
  description,
  keepMounted = true,
  children,
}: {
  id: SettingsPageId;
  description?: string;
  /** Whether what is typed or running here outlasts a switch to another page. */
  keepMounted?: boolean;
  children: ReactNode;
}) {
  return (
    <TabsPanel value={id} keepMounted={keepMounted}>
      <h2 className="text-base font-semibold">
        {PAGES.find((page) => page.id === id)?.title}
      </h2>
      {description && (
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{description}</p>
      )}
      <div className="mt-4">{children}</div>
    </TabsPanel>
  );
}

interface SettingsPagesProps {
  initialPage: SettingsPageId;
  onChatSettingsChange?: () => void;
}

function SettingsPages({ initialPage, onChatSettingsChange }: SettingsPagesProps) {
  const [page, setPage] = useState(initialPage);
  const { configuredProviderIds, newSongsOnlyIds } = useMusicProviderSelection();

  return (
    <Tabs
      value={page}
      onValueChange={(next) => setPage(next as SettingsPageId)}
      orientation="vertical"
      className="grid h-full grid-cols-[11.5rem_minmax(0,1fr)]"
    >
      <div className="border-r border-border bg-well p-3">
        <div className="px-2.5 pt-3 pb-4">
          <DialogTitle>Settings</DialogTitle>
        </div>
        <TabsList aria-label="Settings pages">
          {PAGES.map(({ id, title, Icon }) => (
            <TabsTab key={id} value={id}>
              <TabsTabIcon>
                <Icon />
              </TabsTabIcon>
              {title}
            </TabsTab>
          ))}
        </TabsList>
      </div>

      <div className="min-h-0">
        <SettingsPage id="general">
          <SettingsGroup>
            <AccountSettingsSection />
            <AppearanceSettingsSection />
            <InterfaceSizeSettingsSection />
            <ProjectsFolderSettingsSection />
            <NativeEngineSettingsSection />
            <ReportsSettingsSection />
          </SettingsGroup>
        </SettingsPage>
        <SettingsPage id="shortcuts">
          <ShortcutsSettingsSection />
        </SettingsPage>
        <SettingsPage
          id="keys"
          description="Keys are encrypted by the operating system and never saved in a project."
        >
          <SettingsGroup>
            <CodexSettingsSection onChange={onChatSettingsChange} />
            <OpenAiSettingsSection onKeyChange={onChatSettingsChange} />
            <AnthropicSettingsSection onKeyChange={onChatSettingsChange} />
            <GeminiSettingsSection onKeyChange={onChatSettingsChange} />
            <ElevenLabsSettingsSection />
            <AceMusicSettingsSection />
            <MurekaSettingsSection />
          </SettingsGroup>
        </SettingsPage>
        <SettingsPage id="music">
          <SettingsGroup>
            <MusicProviderSettingsSection />
            <SoundProfilesSection
              enabled={configuredProviderIds.includes("elevenlabs") && !newSongsOnlyIds.includes("elevenlabs")}
              onAddKey={() => setPage("keys")}
            />
          </SettingsGroup>
        </SettingsPage>
        {/* Leaving the page turns off the microphone that a level check opened. */}
        <SettingsPage id="audio" keepMounted={false}>
          <AudioSettingsSection />
        </SettingsPage>
        <SettingsPage id="mcp">
          <McpSettingsSection />
        </SettingsPage>
      </div>
    </Tabs>
  );
}

interface AppSettingsDialogProps {
  open: boolean;
  /** The page it opens on. */
  initialPage?: SettingsPageId;
  onOpenChange: (open: boolean) => void;
  /** A chat provider's key or settings changed. */
  onChatSettingsChange?: () => void;
}

export function AppSettingsDialog({
  open,
  initialPage = "general",
  onOpenChange,
  onChatSettingsChange,
}: AppSettingsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent className="h-[min(38rem,calc(100vh-2rem))] w-[min(52rem,calc(100vw-2rem))] overflow-hidden">
        <SettingsPages
          initialPage={initialPage}
          onChatSettingsChange={onChatSettingsChange}
        />
        <DialogClose
          variant="ghost"
          size="icon-sm"
          className="absolute top-5 right-5"
          aria-label="Close settings"
        >
          <X size={14} aria-hidden />
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}
