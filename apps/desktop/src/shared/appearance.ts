import { z } from "zod";

/** Dark comes first because it is the default. `system` follows the computer. */
export const APPEARANCES = ["dark", "light", "system"] as const;

export const appearanceSchema = z.enum(APPEARANCES);

export type Appearance = z.infer<typeof appearanceSchema>;
