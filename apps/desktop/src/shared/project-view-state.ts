import { SNAP_MODES } from "@composer/song/snap-grid";
import { z } from "zod";

/** How a project's window is arranged. Kept out of the project file, so changing it is never an edit. */
export const projectViewStateSchema = z.object({
  browserOpen: z.boolean(),
  /** Songs saved by older versions have none. */
  snapMode: z.enum(SNAP_MODES).default("1/16"),
});

export type ProjectViewState = z.infer<typeof projectViewStateSchema>;

/** Used by new projects, and by projects with no saved view state. */
export const DEFAULT_PROJECT_VIEW_STATE: ProjectViewState = {
  browserOpen: true,
  snapMode: "1/16",
};
