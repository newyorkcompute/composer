/** What Composer knows about a version that is newer than the one that runs. */
export type AppUpdateStatus =
  | { kind: "none" }
  | {
      /**
       * `misplaced`: macOS runs this copy from a place where it can't change, such as Downloads or
       * the .dmg, so it has to move first. `manual`: installing it failed, so the person has to
       * download it. `restarting`: Composer is about to quit and open again as the new version.
       */
      kind: "downloading" | "ready" | "restarting" | "misplaced" | "manual";
      version: string;
    };
