import "server-only";

import { BodyTooLarge, limitedBody } from "../limited-body";
import { Refusal } from "./refusal";

async function orRefuse<Body>(read: () => Promise<Body>): Promise<Body> {
  try {
    return await read();
  } catch (cause) {
    throw cause instanceof BodyTooLarge ? new Refusal("too_large") : new Refusal("invalid", { cause });
  }
}

/** The text that the app sent, or a refusal if there is more than it ever sends. */
export const readText = (request: Request, maxBytes: number) =>
  orRefuse(() => limitedBody(request, maxBytes).text());

/** The same for a form, such as one with a file. */
export const readForm = (request: Request, maxBytes: number) =>
  orRefuse(() => limitedBody(request, maxBytes).formData());
