/** Deletes an imported audio file that ended up unused. A failure leaves a stray file, no more. */
export async function cleanupStagedAsset(
  assetPath: string,
  projectGeneration: number,
): Promise<void> {
  try {
    await window.composer.files.deleteStagedAsset(assetPath, { projectGeneration });
  } catch {
    // Best effort.
  }
}
