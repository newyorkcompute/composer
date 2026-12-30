import "server-only";
import { cacheLife } from "next/cache";
import { z } from "zod";

import { REPOSITORY_URL } from "./repository";

const manifestSchema = z.object({ currentRelease: z.string().regex(/^\d+\.\d+\.\d+$/) });

/** Kept for a minute, so that a visit doesn't have to wait for GitHub. A failure isn't kept. */
async function publishedVersion(): Promise<string | null> {
  "use cache";
  cacheLife("minutes");
  // The desktop app looks for updates here too. GitHub leaves out drafts and prereleases.
  const response = await fetch(`${REPOSITORY_URL}/releases/latest/download/RELEASES.json`, {
    signal: AbortSignal.timeout(3000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  return manifestSchema.parse(await response.json()).currentRelease;
}

export type MacDownload =
  | { kind: "published"; url: string }
  | { kind: "unpublished" }
  /** GitHub didn't answer, so nobody knows whether there is one. */
  | { kind: "unknown" };

export async function macDownload(): Promise<MacDownload> {
  try {
    const version = await publishedVersion();
    if (!version) return { kind: "unpublished" };
    // Electron Forge names the file. The release workflow builds it on a Mac with an Apple chip.
    const file = `Composer-${version}-arm64.dmg`;
    return { kind: "published", url: `${REPOSITORY_URL}/releases/download/v${version}/${file}` };
  } catch (error) {
    console.error("Looking for the Mac app failed", error);
    return { kind: "unknown" };
  }
}
