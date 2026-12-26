"use client";

import { useEffect, useState } from "react";

import { Button } from "@composer/ui/components/button";
import type { ProjectsFolderStatus } from "../../../shared/projects-folder";
import { SettingsError, SettingsRow } from "./SettingsParts";

export function ProjectsFolderSettingsSection() {
  const [folder, setFolder] = useState<ProjectsFolderStatus | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    window.composer.settings.getProjectsFolder().then(
      (next) => {
        if (!cancelled) setFolder(next);
      },
      () => {
        if (!cancelled) setError("Could not load the projects folder.");
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const change = async (request: () => Promise<ProjectsFolderStatus | null>) => {
    setIsSaving(true);
    setError(null);
    try {
      const next = await request();
      if (next) setFolder(next);
    } catch {
      setError("Could not change the projects folder.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <SettingsRow
      titleId="projects-folder-settings-title"
      title="Projects folder"
      description="New projects are saved here. Changing it doesn't move existing projects."
      control={
        <>
          {folder && !folder.isDefault && (
            <Button
              type="button"
              size="sm"
              variant="quiet"
              disabled={isSaving}
              onClick={() => void change(window.composer.settings.resetProjectsFolder)}
            >
              Use default
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isSaving}
            onClick={() => void change(window.composer.settings.chooseProjectsFolder)}
          >
            Change…
          </Button>
        </>
      }
    >
      {folder && (
        <p className="mt-2 font-mono text-xs break-all">{folder.path}</p>
      )}
      {error && <SettingsError>{error}</SettingsError>}
    </SettingsRow>
  );
}
