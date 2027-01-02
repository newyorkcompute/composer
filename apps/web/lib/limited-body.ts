import "server-only";

/** The body is larger than anything we take. */
export class BodyTooLarge extends Error {}

/**
 * The body of a request, which stops with `BodyTooLarge` after `maxBytes`. Reading text or a form holds all of it in
 * memory, so its size has to be known before.
 */
export function limitedBody({ body, headers }: Request, maxBytes: number): Response {
  // Nobody has to send the real length, so this only saves reading what is honest about it.
  if (Number(headers.get("content-length")) > maxBytes) throw new BodyTooLarge();
  let bytes = 0;
  const limited = body?.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        if (bytes > maxBytes) throw new BodyTooLarge();
        controller.enqueue(chunk);
      },
    }),
  );
  return new Response(limited, { headers: { "content-type": headers.get("content-type") ?? "" } });
}

/** What the JSON in a request says, or null if it is too large or no JSON. */
export async function limitedJson(request: Request, maxBytes: number): Promise<unknown> {
  try {
    return await limitedBody(request, maxBytes).json();
  } catch {
    return null;
  }
}
