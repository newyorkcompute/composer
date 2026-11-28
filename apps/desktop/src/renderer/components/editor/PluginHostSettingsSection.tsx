"use client";

import { useCallback, useEffect, useState } from "react";
import { Puzzle } from "lucide-react";

import { Button } from "@/components/ui/button";

export function PluginHostSettingsSection() {
  const [root, setRoot] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void window.composer.plugins
      .getRoot()
      .then((nextRoot) => {
        if (!cancelled) setRoot(nextRoot);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : "Could not resolve plugins folder.",
        );
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const reveal = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await window.composer.plugins.revealFolder();
      setRoot(await window.composer.plugins.getRoot());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not open plugins folder.",
      );
    } finally {
      setBusy(false);
    }
  }, []);

  return (
    <section
      className="rounded-lg border border-border bg-black/15 p-4"
      aria-labelledby="plugin-host-settings-title"
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 rounded-md border border-border bg-(--surface-control) p-2 text-muted-foreground">
          <Puzzle size={16} aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <h2 id="plugin-host-settings-title" className="text-sm font-medium">
            Plugin host
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Host instruments and effects as Composer Plugin Packages. Place a
            folder with <code className="text-caption">composer-plugin.json</code>{" "}
            in the user plugins directory to load third-party FX and instruments.
          </p>
          {root ? (
            <p
              className="mt-2 truncate font-mono text-caption text-muted-foreground"
              title={root}
            >
              {root}
            </p>
          ) : null}
          {error ? (
            <p className="mt-2 text-xs text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <div className="mt-3">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => {
                void reveal();
              }}
            >
              Reveal plugins folder
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
