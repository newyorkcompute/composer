import { z } from "zod";

/**
 * Zod tests for `eval` when the first schema is made, which the window's content
 * security policy blocks and reports. Import this before anything that has schemas.
 */
z.config({ jitless: true });
