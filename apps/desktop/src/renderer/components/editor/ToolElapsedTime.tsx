"use client";

import { useEffect, useState } from "react";

const HINTS: Record<string, string> = {
  addLayer: "usually about a minute",
};

/** Most tools finish before anyone wonders how long they take. */
const SHOW_AFTER_SECONDS = 3;

/** Shows that a slow tool is still working. */
export function ToolElapsedTime({ toolName }: { toolName: string }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const startedAt = Date.now();
    const timer = setInterval(
      () => setSeconds(Math.floor((Date.now() - startedAt) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, []);

  if (seconds < SHOW_AFTER_SECONDS) return null;
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const hint = HINTS[toolName];
  return (
    <span className="ms-auto shrink-0 tabular-nums">
      {hint && <>{hint} · </>}
      {/* The chat is a live region, which would read out every second. */}
      <span aria-hidden>{clock}</span>
    </span>
  );
}
