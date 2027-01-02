import { z } from "zod";

/** A credit is one cent of what AI costs us. */
export const MICROS_PER_CREDIT = 10_000;

const microsSchema = z.number().int();

/** What an account can still spend, in millionths of a dollar. */
export const creditBalanceSchema = z.object({
  totalMicros: microsSchema,
  trialMicros: microsSchema,
  planMicros: microsSchema,
  topUpMicros: microsSchema,
  /** When the plan's credits run out. Null if there are none left. */
  planEndsAt: z.string().nullable(),
  /** Whether credits can pay for new songs from ElevenLabs. We can turn that off at any time. */
  elevenLabs: z.boolean().optional(),
  /** Whether people can publish songs on the website. */
  songs: z.boolean().optional(),
  /** What their songs on the website say they are by. Missing until they have a profile. */
  profileName: z.string().optional(),
});

export type CreditBalance = z.infer<typeof creditBalanceSchema>;

/** Whole credits, rounded down so that nobody sees one they can't spend. */
export function toCredits(micros: number): number {
  return Math.max(0, Math.floor(micros / MICROS_PER_CREDIT));
}
