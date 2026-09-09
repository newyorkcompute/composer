"use client";

import { useCallback, useState } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ElevenLabsSettingsSection } from "./ElevenLabsSettingsSection";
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
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-60 overscroll-contain bg-black/65 backdrop-blur-[2px]" />
        <DialogPrimitive.Content
          className="fixed left-1/2 top-1/2 z-60 w-[min(42rem,calc(100vw-2rem))] max-h-[calc(100vh-2rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-xl border border-border bg-(--surface-floating) text-foreground shadow-(--shadow-floating) outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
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
                Configure providers used by Composer.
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

          <div className="space-y-4 p-5">
            {open && (
              <>
                <OpenAiSettingsSection
                  onConfiguredChange={handleOpenAiConfiguredChange}
                />
                <ElevenLabsSettingsSection
                  onConfiguredChange={handleElevenLabsConfiguredChange}
                />
              </>
            )}
            <SoundProfilesSection enabled={elevenLabsConfigured} />
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
