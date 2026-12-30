import type { Feature } from "../../shared/features";

/** Tells the main process that someone used a feature, which it counts unless they turned that off. */
export function countFeature(feature: Feature): void {
  window.composer.reports.countFeature(feature).catch(() => undefined);
}
