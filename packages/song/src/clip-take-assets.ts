export const MAX_CLIP_TAKES = 50;

/** How often a clip can change to another take and back. */
export const MAX_TAKE_PARTS = 2000;

/** Every audio file a clip needs, including those of takes it is not playing. */
export function clipAssetPaths(clip: {
  assetPath: string;
  otherTakes?: readonly { assetPath: string }[];
}): string[] {
  return [
    clip.assetPath,
    ...(clip.otherTakes ?? []).map(({ assetPath }) => assetPath),
  ];
}
