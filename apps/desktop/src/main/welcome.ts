import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { pathExists } from "./path-exists";

/** Whether the welcome screen still has to be shown. Its file is there once someone closed it. */
export class Welcome {
  private readonly doneFile: string;

  constructor(userDataDirectory: string) {
    this.doneFile = path.join(userDataDirectory, "welcome.json");
  }

  async isDue(): Promise<boolean> {
    return !(await pathExists(this.doneFile));
  }

  async finish(): Promise<void> {
    await mkdir(path.dirname(this.doneFile), { recursive: true });
    await writeFile(this.doneFile, "{}", "utf8");
  }
}
