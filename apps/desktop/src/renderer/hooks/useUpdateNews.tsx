"use client";

import { useEffect } from "react";

import { Button } from "@composer/ui/components/button";
import { toast } from "@composer/ui/components/toast";
import { WHATS_NEW } from "@/lib/whats-new";

/** Says once, after an update, what is new. */
export function useUpdateNews() {
  useEffect(() => {
    void window.composer.updates.takeNews().then((isDue) => {
      if (isDue) showNews();
    });
  }, []);
}

function showNews() {
  toast({
    title: `What’s new in Composer ${WHATS_NEW.version}`,
    description: (
      <>
        <ul className="mt-1 flex list-disc flex-col gap-1 ps-4 text-pretty">
          {WHATS_NEW.points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
        <Button
          variant="outline"
          size="sm"
          className="mt-3"
          onClick={() => void window.composer.updates.openReleaseNotes()}
        >
          See all changes
        </Button>
      </>
    ),
    duration: Infinity,
  });
}
