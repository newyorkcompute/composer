"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import type { ProjectsFolderStatus } from "../../../shared/projects-folder";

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
    <section
      className="rounded-lg border border-border bg-black/15 p-4"
      aria-labelledby="projects-folder-settings-title"
    >
      <h2 id="projects-folder-settings-title" className="text-sm font-medium">
        Projects folder
      </h2>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        New projects are saved here. Changing it doesn&apos;t move existing
        projects.
      </p>
      {folder && (
        <p className="mt-3 font-mono text-xs break-all">{folder.path}</p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isSaving}
          onClick={() => void change(window.composer.settings.chooseProjectsFolder)}
        >
          Change…
        </Button>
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
      </div>
      {error && (
        <p className="mt-3 text-xs text-(--red)" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
