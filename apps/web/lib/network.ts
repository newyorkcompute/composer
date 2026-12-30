import "server-only";
import { createHmac } from "node:crypto";

import { requireSupabaseSettings } from "./supabase/settings";

/** Tells apart where requests come from, without keeping the address itself. */
export function networkOf(headers: Pick<Headers, "get">): string {
  return createHmac("sha256", requireSupabaseSettings().SUPABASE_SECRET_KEY)
    .update(headers.get("x-real-ip") ?? "unknown")
    .digest("hex");
}
