import {
  MAX_PICTURE_CHARS,
  PICTURE_TYPE,
  type ChatPicture,
} from "@composer/assistant/chat-pictures";

/** Above this, the models shrink a picture themselves. */
const MAX_SIDE = 2048;
const MAX_PIXELS = 2_400_000;
/** Small staves and labels blur below the first. */
const QUALITIES = [0.9, 0.75, 0.5];

export function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function draw(bitmap: ImageBitmap, scale: number, quality: number): Promise<string> {
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.round(bitmap.width * scale)),
    Math.max(1, Math.round(bitmap.height * scale)),
  );
  const context = canvas.getContext("2d")!;
  // Sheet music is often black on nothing, which a model would see as black on black.
  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return toDataUrl(await canvas.convertToBlob({ type: PICTURE_TYPE, quality }));
}

/** Makes a file small enough for the chat. Throws an error to show when it isn't a picture. */
export async function readPicture(file: File): Promise<ChatPicture> {
  if (file.type === "application/pdf") {
    throw new Error("The chat can’t open PDFs yet. Take a screenshot of the page and paste it here.");
  }
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(`Couldn’t open “${file.name}”. Use a PNG, JPEG or WebP picture.`);
  });
  try {
    const { width, height } = bitmap;
    let scale = Math.min(
      1,
      MAX_SIDE / Math.max(width, height),
      Math.sqrt(MAX_PIXELS / (width * height)),
    );
    for (;;) {
      for (const quality of QUALITIES) {
        const url = await draw(bitmap, scale, quality);
        if (url.length <= MAX_PICTURE_CHARS) {
          return { type: "file", mediaType: PICTURE_TYPE, url: url as ChatPicture["url"] };
        }
      }
      scale *= 0.7;
    }
  } finally {
    bitmap.close();
  }
}
