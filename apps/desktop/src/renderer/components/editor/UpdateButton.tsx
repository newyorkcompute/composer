"use client";

import { useEffect, useState } from "react";

import { ToolbarButton } from "@ui-sdk/react/toolbar";
import { Button } from "@composer/ui/components/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@composer/ui/components/tooltip";

import type { AppUpdateStatus } from "../../../shared/app-update";

/** Appears once a newer version of Composer waits for a restart, or for a download by hand. */
export function UpdateButton() {
  const [status, setStatus] = useState<AppUpdateStatus>({ kind: "none" });

  useEffect(() => {
    const { getStatus, onChange } = window.composer.updates;
    void getStatus().then(setStatus);
    return onChange(setStatus);
  }, []);

  if (status.kind !== "ready" && status.kind !== "manual") return null;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <ToolbarButton
            render={
              <Button
                size="xs"
                className="shrink-0"
                onClick={() => void window.composer.updates.install()}
              />
            }
          />
        }
      >
        Update
      </TooltipTrigger>
      <TooltipContent>
        {status.kind === "ready"
          ? `Restart to use Composer ${status.version}`
          : `Download Composer ${status.version}`}
      </TooltipContent>
    </Tooltip>
  );
}
