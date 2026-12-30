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

/** The address of the newest Mac app, or null while none is published. */
export async function macDownload(): Promise<string | null> {
  try {
    const version = await publishedVersion();
    // Electron Forge names the file. The release workflow builds it on a Mac with an Apple chip.
    return version && `${REPOSITORY_URL}/releases/download/v${version}/Composer-${version}-arm64.dmg`;
  } catch (error) {
    console.error("Looking for the Mac app failed", error);
    return null;
  }
}
