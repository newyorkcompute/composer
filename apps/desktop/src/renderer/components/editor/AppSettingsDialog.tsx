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
import { AnthropicSettingsSection } from "./AnthropicSettingsSection";
import { AppearanceSettingsSection } from "./AppearanceSettingsSection";
import { ElevenLabsSettingsSection } from "./ElevenLabsSettingsSection";
import { GeminiSettingsSection } from "./GeminiSettingsSection";
import { InterfaceSizeSettingsSection } from "./InterfaceSizeSettingsSection";
import { McpSettingsSection } from "./McpSettingsSection";
import { MusicProviderSettingsSection } from "./MusicProviderSettingsSection";
import { OpenAiSettingsSection } from "./OpenAiSettingsSection";
import { ProjectsFolderSettingsSection } from "./ProjectsFolderSettingsSection";
import { RecordingSettingsSection } from "./RecordingSettingsSection";
import { SoundProfilesSection } from "./SoundProfilesSection";

interface AppSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A chat provider's key or settings changed. */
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent>
        <div className="flex items-center gap-3 border-b border-border px-5 py-4">
          <div>
            <DialogTitle>Settings</DialogTitle>
            <DialogDescription>
              Configure the interface, providers, recording, projects and local editor control.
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
        </div>

        <div className="space-y-4 p-5">
          <AppearanceSettingsSection />
          <InterfaceSizeSettingsSection />
          <OpenAiSettingsSection onChange={onChatSettingsChange} />
          <AnthropicSettingsSection onKeyChange={onChatSettingsChange} />
          <GeminiSettingsSection onKeyChange={onChatSettingsChange} />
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
