import type { AiPayment, CreditsStatus } from "../../shared/credits";
import { refreshMusicProviderSelection } from "./music-provider-selection";

/** Undefined until it has loaded. */
let status: CreditsStatus | undefined;
const listeners = new Set<() => void>();
let stopListening: (() => void) | null = null;

function publish(next: CreditsStatus): void {
  // Credits bring Lyria along, and sometimes ElevenLabs. Those go when the credits do.
  if (next?.payment !== status?.payment || next?.elevenLabs !== status?.elevenLabs) void refreshMusicProviderSelection();
  status = next;
  for (const listener of listeners) listener();
}

/** Starts with the first listener, and keeps up with the balance until the last one leaves. */
export function subscribeCredits(listener: () => void): () => void {
  listeners.add(listener);
  if (!stopListening) {
    stopListening = window.composer.credits.onChange(publish);
    window.composer.credits.get().then(publish, () => publish(null));
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    stopListening?.();
    stopListening = null;
    status = undefined;
  };
}

/** Asks our server again. Listeners hear the answer. */
export function refreshCredits(): void {
  window.composer.credits.get().catch(() => undefined);
}

export const getCredits = () => status;

export const paysWithCredits = () => status?.payment === "credits";

export async function setAiPayment(payment: AiPayment): Promise<void> {
  publish(await window.composer.credits.setPayment(payment));
}
