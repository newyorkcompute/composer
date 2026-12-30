"use client";

import { ChevronDownIcon, DownloadIcon } from "lucide-react";
import { useRef } from "react";
import { buttonVariants } from "@composer/ui/components/button";
import { cn } from "@composer/ui/lib/utils";
import { InstallSteps, MAC_NEEDED } from "@/components/InstallSteps";

/** The steps open with the download, because macOS blocks the app the first time. */
export function DownloadForMac({ url }: { url: string }) {
  const stepsRef = useRef<HTMLDetailsElement>(null);
  return (
    <div className="flex max-w-lg flex-col items-start gap-3">
      <a
        href={url}
        className={cn(buttonVariants({ size: "xl" }))}
        onClick={() => {
          if (stepsRef.current) stepsRef.current.open = true;
        }}
      >
        <DownloadIcon aria-hidden className="size-5" />
        Download for Mac
      </a>
      <p className="text-sm text-muted-foreground">{MAC_NEEDED}</p>
      <details ref={stepsRef} className="group">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-sm font-medium transition-colors hover:text-muted-foreground [&::-webkit-details-marker]:hidden">
          How to install it
          <ChevronDownIcon
            aria-hidden
            className="size-4 transition-transform duration-200 group-open:rotate-180"
          />
        </summary>
        <div className="pt-1">
          <InstallSteps />
        </div>
      </details>
    </div>
  );
}
