/** What Composer knows about a version that is newer than the one that runs. */
export type AppUpdateStatus =
  | { kind: "none" }
  | {
      /** `manual`: this copy can't install it, so the person has to download it. */
      kind: "downloading" | "ready" | "manual";
      version: string;
    };
