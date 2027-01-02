import { z } from "zod";

export const aiPaymentSchema = z.enum(["credits", "keys"]);

/** Whether AI requests are paid with Composer credits, or go out with the user's own keys. */
export type AiPayment = z.infer<typeof aiPaymentSchema>;

/** Null when nobody is signed in to Composer. */
export type CreditsStatus = {
  payment: AiPayment;
  /** Whole credits left. Null when our server could not say. */
  credits: number | null;
  /** Credits can also pay for new songs from ElevenLabs. */
  elevenLabs?: boolean;
  /** Songs can go on the website. */
  songs?: boolean;
  /** The name on their page of the website. Missing until they have one. */
  profileName?: string;
} | null;
