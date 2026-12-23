import { readFile } from "node:fs/promises";
import path from "node:path";

import {
  DEFAULT_PROJECT_VIEW_STATE,
  projectViewStateSchema,
  type ProjectViewState,
} from "../shared/project-view-state";

export const VIEW_STATE_FILENAME = "view-state.json";

/** A missing or damaged file must never stop a project from opening. */
export async function readProjectViewState(
  directory: string,
): Promise<ProjectViewState> {
  try {
    return projectViewStateSchema.parse(
      JSON.parse(await readFile(path.join(directory, VIEW_STATE_FILENAME), "utf8")),
    );
  } catch {
    return DEFAULT_PROJECT_VIEW_STATE;
  }
}
