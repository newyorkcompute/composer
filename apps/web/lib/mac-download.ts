import "server-only";
import { cacheLife } from "next/cache";
import { z } from "zod";

import { canSignUp } from "./new-users";
import { REPOSITORY_URL } from "./repository";

const manifestSchema = z.object({ currentRelease: z.string().regex(/^\d+\.\d+\.\d+$/) });

/**
 * Where to download the Mac app, or null while no version is published. Pages that use it stay
 * static: they are made again after a minute, so a release shows up without a deployment.
 */
export async function macDownload(): Promise<string | null> {
  "use cache";
  cacheLife("minutes");
  try {
    // The desktop app looks for updates here too. GitHub leaves out drafts and prereleases.
    const response = await fetch(`${REPOSITORY_URL}/releases/latest/download/RELEASES.json`, {
      signal: AbortSignal.timeout(3000),
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    const { currentRelease } = manifestSchema.parse(await response.json());
    // Electron Forge names the file. The release workflow builds it on a Mac with an Apple chip.
    const file = `Composer-${currentRelease}-arm64.dmg`;
    return `${REPOSITORY_URL}/releases/download/v${currentRelease}/${file}`;
  } catch (error) {
    console.error("Looking for the Mac app failed", error);
    // Nobody knows the version now, but this page of GitHub's has the file.
    return `${REPOSITORY_URL}/releases/latest`;
  }
}

/** The same for people without an account. Null also while we take no new ones, who get the waitlist. */
export async function downloadForNewUsers(): Promise<string | null> {
  const [isOpen, download] = await Promise.all([canSignUp(), macDownload()]);
  return isOpen ? download : null;
}
