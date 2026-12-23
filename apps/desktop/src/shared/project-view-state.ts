import { z } from "zod";

/** How a project's window is arranged. Kept out of the project file, so changing it is never an edit. */
export const projectViewStateSchema = z.object({
  browserOpen: z.boolean(),
});

export type ProjectViewState = z.infer<typeof projectViewStateSchema>;

/** Used by new projects, and by projects with no saved view state. */
export const DEFAULT_PROJECT_VIEW_STATE: ProjectViewState = {
  browserOpen: true,
};
