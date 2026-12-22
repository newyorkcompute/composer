export const MAX_CLIP_TAKES = 50;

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
