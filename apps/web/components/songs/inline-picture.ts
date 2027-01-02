/** For the drawn previews of links, which can't load a picture by its address. */
export const inlinePicture = (type: string, file: ArrayBuffer | Buffer) =>
  `data:${type};base64,${Buffer.from(file as ArrayBuffer).toString("base64")}`;

/** One of someone's own pictures, which are always JPEG. Null without one, or when it can't be reached. */
export async function inlineOwnPicture(address: string | null): Promise<string | null> {
  if (!address) return null;
  try {
    const response = await fetch(address, { signal: AbortSignal.timeout(5_000) });
    return response.ok ? inlinePicture("image/jpeg", await response.arrayBuffer()) : null;
  } catch {
    return null;
  }
}
