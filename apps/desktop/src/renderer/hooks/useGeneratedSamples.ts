import { useCallback, useEffect, useRef, useState } from "react";

import type { SampleLibraryEntry } from "../../shared/sample-library";

/** Audio generated in any project, newest first. Kept up to date while `active`. */
export function useGeneratedSamples(active: boolean) {
  const [generated, setGenerated] = useState<SampleLibraryEntry[]>([]);
  const latestRequest = useRef(0);

  const refreshGenerated = useCallback(() => {
    latestRequest.current += 1;
    const request = latestRequest.current;
    window.composer.library.listGenerated().then(
      (entries) => {
        // Several files can arrive at once, and an older list can come back last.
        if (request === latestRequest.current) setGenerated(entries);
      },
      (error: unknown) => {
        // The sample folders still work without it.
        console.error("Could not list generated audio:", error);
      },
    );
  }, []);

  useEffect(() => {
    if (!active) return;
    refreshGenerated();
    return window.composer.library.onGeneratedChanged(refreshGenerated);
  }, [active, refreshGenerated]);

  return { generated, refreshGenerated };
}
