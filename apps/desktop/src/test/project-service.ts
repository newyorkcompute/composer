import path from "node:path";

import { ProjectService } from "../main/project-service";
import { ProjectsFolder } from "../main/projects-folder";

/** A service that keeps its projects folder inside the test's own directory. */
export function createTestProjectService(userDataDirectory: string): ProjectService {
  return new ProjectService(
    userDataDirectory,
    new ProjectsFolder(userDataDirectory, path.join(userDataDirectory, "Music", "Composer")),
  );
}
