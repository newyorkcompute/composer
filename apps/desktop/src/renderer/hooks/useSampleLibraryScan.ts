import { useCallback, useEffect, useRef, useState } from "react";

import { errorMessage } from "@/lib/ipc-error-message";
import {
  parseSampleLibraryScanProgress,
  type SampleLibraryEntry,
  type SampleLibraryRoot,
  type SampleLibraryScanProgress,
} from "../../shared/sample-library";

/**
 * The added sample folders and what is in them, scanned while `active`.
 * `onError` gets a message when a scan fails, and null when a new one starts.
 */
export function useSampleLibraryScan(
  active: boolean,
  onError: (message: string | null) => void,
) {
  const [roots, setRoots] = useState<SampleLibraryRoot[]>([]);
  const [entries, setEntries] = useState<SampleLibraryEntry[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [loadingRequest, setLoadingRequest] = useState<number | null>(0);
  const [scanProgress, setScanProgress] = useState<SampleLibraryScanProgress | null>(
    null,
  );
  const refreshRequestRef = useRef(0);
  const scanningRef = useRef(false);
  const loading = loadingRequest !== null;

  const startScan = useCallback((requestId: number, force: boolean) => {
    refreshRequestRef.current = requestId;
    scanningRef.current = true;
    setScanProgress(null);
    // Reopening the panel mostly reads what the last scan kept, too fast to show that it loads.
    // If it does scan, the first progress shows it.
    if (force) setLoadingRequest(requestId);
    onError(null);
  }, [onError]);

  const finishScan = useCallback((requestId: number) => {
    if (refreshRequestRef.current !== requestId) return;
    scanningRef.current = false;
    setLoadingRequest(null);
  }, []);

  const refresh = useCallback(async (force = false) => {
    const requestId = refreshRequestRef.current + 1;
    startScan(requestId, force);
    try {
      const [nextRoots, scan] = await Promise.all([
        window.composer.library.listRoots(),
        window.composer.library.listEntries(force),
      ]);
      if (refreshRequestRef.current !== requestId) return;
      setRoots(nextRoots);
      setEntries(scan.entries);
      setTruncated(scan.truncated);
    } catch (err) {
      if (refreshRequestRef.current !== requestId) return;
      onError(errorMessage(err, "Failed to load library."));
    } finally {
      finishScan(requestId);
    }
  }, [finishScan, onError, startScan]);

  useEffect(() => {
    return window.composer.library.onScanProgress((progress) => {
      if (!scanningRef.current) return;
      const parsed = parseSampleLibraryScanProgress(progress);
      if (!parsed) return;
      setScanProgress(parsed);
      setLoadingRequest(refreshRequestRef.current);
    });
  }, []);

  useEffect(() => {
    if (!active) return;
    void refresh();
    return () => {
      refreshRequestRef.current += 1;
      scanningRef.current = false;
    };
  }, [active, refresh]);

  return { roots, entries, truncated, loading, scanProgress, refresh };
}
