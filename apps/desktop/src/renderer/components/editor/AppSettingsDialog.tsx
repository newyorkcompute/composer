"use client";

import { useCallback, useState } from "react";
import { X } from "lucide-react";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { ChatProviderSettingsSection } from "./ChatProviderSettingsSection";
import { ElevenLabsSettingsSection } from "./ElevenLabsSettingsSection";
import { GeminiSettingsSection } from "./GeminiSettingsSection";
import { McpSettingsSection } from "./McpSettingsSection";
import { MusicProviderSettingsSection } from "./MusicProviderSettingsSection";
import { OpenAiSettingsSection } from "./OpenAiSettingsSection";
import { ProjectsFolderSettingsSection } from "./ProjectsFolderSettingsSection";
import { RecordingSettingsSection } from "./RecordingSettingsSection";
import { SoundProfilesSection } from "./SoundProfilesSection";

interface AppSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The chat provider or one of its keys changed. */
  onChatSettingsChange?: () => void;
}

export function AppSettingsDialog({
  open,
  onOpenChange,
  onChatSettingsChange,
}: AppSettingsDialogProps) {
  const [elevenLabsConfigured, setElevenLabsConfigured] = useState(false);
  const handleElevenLabsConfiguredChange = useCallback((configured: boolean) => {
    setElevenLabsConfigured(configured);
  }, []);
  const [keysToken, setKeysToken] = useState(0);
  const handleChatKeyChange = useCallback(() => {
    setKeysToken((token) => token + 1);
    onChatSettingsChange?.();
  }, [onChatSettingsChange]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent>
        <header className="flex items-center gap-3 border-b border-border px-5 py-4">
          <div>
            <DialogTitle>Settings</DialogTitle>
            <DialogDescription>
              Configure providers, recording, projects and local editor control.
            </DialogDescription>
          </div>
          <DialogClose
            variant="ghost"
            size="icon-sm"
            className="ml-auto"
            aria-label="Close settings"
          >
            <X size={14} aria-hidden />
          </DialogClose>
        </header>

        <div className="space-y-4 p-5">
          <ChatProviderSettingsSection
            refreshToken={keysToken}
            onChange={onChatSettingsChange}
          />
          <GeminiSettingsSection onKeyChange={handleChatKeyChange} />
          <OpenAiSettingsSection onConfiguredChange={handleChatKeyChange} />
          <MusicProviderSettingsSection />
          <ElevenLabsSettingsSection
            onConfiguredChange={handleElevenLabsConfiguredChange}
          />
          <SoundProfilesSection enabled={elevenLabsConfigured} />
          <RecordingSettingsSection />
          <ProjectsFolderSettingsSection />
          <McpSettingsSection />
        </div>
      </DialogContent>
    </Dialog>
  );
}
