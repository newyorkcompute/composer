import "server-only";

import { supabaseSettings } from "../supabase/settings";

/** Until `SONGS` is `on`, no page or route about songs exists. */
export const songsAreOn = () => process.env.SONGS === "on" && supabaseSettings() !== null;
