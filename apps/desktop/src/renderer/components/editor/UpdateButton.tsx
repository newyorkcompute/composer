"use client";

import { useEffect, useState } from "react";

import { LoaderCircle } from "lucide-react";
import { ToolbarButton } from "@ui-sdk/react/toolbar";
import { Button } from "@composer/ui/components/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@composer/ui/components/tooltip";

import type { AppUpdateStatus } from "../../../shared/app-update";

const TOOLTIPS = {
  ready: (version: string) => `Restart to use Composer ${version}`,
  restarting: (version: string) => `Composer ${version} opens in a few seconds`,
  misplaced: (version: string) => `Get Composer ${version}`,
  manual: (version: string) => `Get Composer ${version}`,
};

/** Appears once a newer version of Composer waits for a restart, or can't install by itself. */
export function UpdateButton() {
  const [status, setStatus] = useState<AppUpdateStatus>({ kind: "none" });

  useEffect(() => {
    const { getStatus, onChange } = window.composer.updates;
    void getStatus().then(setStatus);
    return onChange(setStatus);
  }, []);

  if (status.kind === "none" || status.kind === "downloading") return null;
  const isRestarting = status.kind === "restarting";
  return (
    <span className="flex shrink-0 transition duration-(--motion-slow) starting:scale-96 starting:opacity-0">
      <Tooltip>
        <TooltipTrigger
          render={
            <ToolbarButton
              render={
                <Button
                  size="xs"
                  className="shrink-0"
                  aria-disabled={isRestarting || undefined}
                  onClick={isRestarting ? undefined : () => void window.composer.updates.install()}
                />
              }
            />
          }
        >
          {isRestarting && <LoaderCircle aria-hidden className="animate-spin" />}
          {isRestarting ? "Restarting…" : "Update"}
        </TooltipTrigger>
        <TooltipContent>
          {TOOLTIPS[status.kind](status.version)}
        </TooltipContent>
      </Tooltip>
    </span>
  );
}
