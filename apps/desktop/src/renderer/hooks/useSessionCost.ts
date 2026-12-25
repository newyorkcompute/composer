"use client";

import { useEffect, useState } from "react";

import { addSpend, NO_COST, type SessionCost } from "../../shared/session-cost";

/** Adds up what AI costs while a song is open. Its chat sets where the count starts. */
export function useSessionCost() {
  const [cost, setCost] = useState<SessionCost>(NO_COST);
  useEffect(
    () => window.composer.chat.onSpend((spend) => setCost((now) => addSpend(now, spend))),
    [],
  );
  return [cost, setCost] as const;
}
