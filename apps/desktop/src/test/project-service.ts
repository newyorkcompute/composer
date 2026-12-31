import path from "node:path";

import { OpenProjectFolders } from "../main/open-project-folders";
import { ProjectService } from "../main/project-service";
import { ProjectsFolder } from "../main/projects-folder";
import { RecentProjects } from "../main/recent-projects";
import { recoveryFolder } from "../main/recovery-folders";

interface TestWindow {
  number?: number;
  folders?: OpenProjectFolders;
  show?: () => void;
  projectsFolder?: ProjectsFolder;
}

/** A service that keeps its projects folder inside the test's own directory. */
export function createTestProjectService(
  userDataDirectory: string,
  {
    number = 1,
    folders = new OpenProjectFolders(),
    show = () => undefined,
    projectsFolder = new ProjectsFolder(userDataDirectory, path.join(userDataDirectory, "Music", "Composer")),
  }: TestWindow = {},
): ProjectService {
  return new ProjectService(userDataDirectory, projectsFolder, {
    recoveryDirectory: recoveryFolder(userDataDirectory, number),
    recentProjects: new RecentProjects(userDataDirectory),
    openFolder: folders.forWindow(show),
  });
}
