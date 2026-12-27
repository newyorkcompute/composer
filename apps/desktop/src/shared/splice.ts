import { z } from "zod";

/** Custom MIME for dragging a Splice sound onto the arrangement. */
export const SPLICE_SOUND_MIME = "application/x-composer-splice-sound";

/** Splice's sounds stay in a folder of their own, so that Composer can tell them apart later. */
export const SPLICE_ASSET_DIRECTORY = "assets/splice";

export const SPLICE_AI_REFUSAL =
  "Splice’s terms don’t allow its sounds to be used with generative AI. Mute or leave out the Splice clips, then try again. Nothing was sent.";

export function isSpliceAsset(assetPath: string): boolean {
  return assetPath.startsWith(`${SPLICE_ASSET_DIRECTORY}/`);
}

export const spliceSoundRefSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).max(255),
});
/** Enough to download a sound. */
export type SpliceSoundRef = z.infer<typeof spliceSoundRefSchema>;

/** A sound's own page. */
export const splicePageSchema = z.url().startsWith("https://splice.com/sounds/");

export const SPLICE_PLANS_PAGE = "https://splice.com/plans";

/** The only addresses that Composer opens for Splice. */
export const spliceOpenPageSchema = z.union([splicePageSchema, z.literal(SPLICE_PLANS_PAGE)]);

/** Splice refused a download until the person has a plan with credits. */
export interface SpliceNeedsPlan {
  needsPlan: true;
}

export interface SpliceSound extends SpliceSoundRef {
  kind: "loop" | "one-shot";
  pack: string | null;
  bpm: number | null;
  key: string | null;
  durationSeconds: number | null;
  page: string | null;
}

export const spliceSearchRequestSchema = z.object({
  query: z.string().trim().min(1).max(200),
  kind: z.enum(["loop", "one-shot"]).optional(),
  page: z.number().int().min(1).max(100),
});
export type SpliceSearchRequest = z.infer<typeof spliceSearchRequestSchema>;

export interface SpliceSearchResult {
  sounds: SpliceSound[];
  total: number;
  hasMore: boolean;
}

export interface SpliceStatus {
  connected: boolean;
}
