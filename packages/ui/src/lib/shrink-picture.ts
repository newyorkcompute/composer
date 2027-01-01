/**
 * Cuts a picture to this size from its middle and shrinks it, so that a photo from a phone needn't be sent whole.
 * Null for a file that the browser can't open as a picture.
 */
export async function shrinkPicture(
  file: Blob,
  { width, height }: { width: number; height: number },
): Promise<Blob | null> {
  const source = await createImageBitmap(file).catch(() => null);
  if (!source) return null;
  const scale = Math.max(width / source.width, height / source.height);
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  if (!context) return null;
  // What is transparent would turn black in a JPEG.
  context.fillStyle = "white";
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = "high";
  const [drawnWidth, drawnHeight] = [source.width * scale, source.height * scale];
  context.drawImage(source, (width - drawnWidth) / 2, (height - drawnHeight) / 2, drawnWidth, drawnHeight);
  source.close();
  return canvas.convertToBlob({ type: "image/jpeg", quality: 0.88 });
}
