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
import { ElevenLabsSettingsSection } from "./ElevenLabsSettingsSection";
import { GeminiSettingsSection } from "./GeminiSettingsSection";
import { McpSettingsSection } from "./McpSettingsSection";
import { MusicProviderSettingsSection } from "./MusicProviderSettingsSection";
import { OpenAiSettingsSection } from "./OpenAiSettingsSection";
import { SoundProfilesSection } from "./SoundProfilesSection";

interface AppSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenAiConfiguredChange?: (configured: boolean) => void;
}

export function AppSettingsDialog({
  open,
  onOpenChange,
  onOpenAiConfiguredChange,
}: AppSettingsDialogProps) {
  const [elevenLabsConfigured, setElevenLabsConfigured] = useState(false);
  const handleElevenLabsConfiguredChange = useCallback((configured: boolean) => {
    setElevenLabsConfigured(configured);
  }, []);
  const handleOpenAiConfiguredChange = useCallback(
    (configured: boolean) => {
      onOpenAiConfiguredChange?.(configured);
    },
    [onOpenAiConfiguredChange],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent>
        <header className="flex items-center gap-3 border-b border-border px-5 py-4">
          <div>
            <DialogTitle>Settings</DialogTitle>
            <DialogDescription>
              Configure providers and local editor control.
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
          <OpenAiSettingsSection
            onConfiguredChange={handleOpenAiConfiguredChange}
          />
          <MusicProviderSettingsSection />
          <ElevenLabsSettingsSection
            onConfiguredChange={handleElevenLabsConfiguredChange}
          />
          <GeminiSettingsSection />
          <SoundProfilesSection enabled={elevenLabsConfigured} />
          <McpSettingsSection />
        </div>
      </DialogContent>
    </Dialog>
  );
}
