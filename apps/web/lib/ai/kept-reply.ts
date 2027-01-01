import "server-only";
import { getCache } from "@vercel/functions";
import { z } from "zod";

/** How long a reply can be fetched again, or a note about its request lasts. The privacy page says so too. */
const KEPT_SECONDS = 15 * 60;
/** Vercel's cache takes 2 MB at a time, and base64 makes this a third larger. */
const PIECE_BYTES = 1024 * 1024;
const LOOK_AGAIN_MS = 2_000;

const noteSchema = z.union([z.literal("running"), z.object({ pieces: z.number().int().positive() })]);

/**
 * A copy of the reply to a paid request, for an app whose connection was lost before all of it arrived.
 * It is in Vercel's cache, which can drop it early. So a missing copy says nothing about whether the
 * request ran or was paid for.
 */
export class KeptReply {
  private readonly cache = getCache();
  private readonly key: string;

  /** The account is part of the name, so nobody can fetch another account's reply. */
  constructor(kind: "chat" | "music" | "summary", accountId: string, requestId: string) {
    this.key = `reply:${kind}:${accountId}:${requestId}`;
  }

  /** Call it before the request starts to cost something. */
  start(): Promise<void> {
    return this.write("", "running");
  }

  /** Call it if the request was turned away after all. */
  async forget(): Promise<void> {
    try {
      await this.cache.delete(this.key);
    } catch (error) {
      console.error("A note about a request could not be removed:", error);
    }
  }

  /** Keeps the whole reply once it has ended. */
  async keep(reply: ReadableStream<Uint8Array>): Promise<void> {
    const bytes = Buffer.from(await new Response(reply).arrayBuffer());
    const pieces = Math.max(1, Math.ceil(bytes.length / PIECE_BYTES));
    await Promise.all(
      Array.from({ length: pieces }, (_, index) =>
        this.write(`:${index}`, bytes.toString("base64", index * PIECE_BYTES, (index + 1) * PIECE_BYTES)),
      ),
    );
    await this.write("", { pieces });
  }

  keepText(text: string): Promise<void> {
    return this.write(":text", text);
  }

  async readText(): Promise<string | null> {
    return z.string().safeParse(await this.read(":text")).data ?? null;
  }

  /**
   * The reply again, once it is ready, or null if there is no such request. Until then it sends empty
   * lines, which mean nothing in a chat or a music reply but keep the connection open.
   */
  async replay(outOfTime: AbortSignal, ifLost: string): Promise<ReadableStream<Uint8Array> | null> {
    let note = await this.readNote();
    if (!note) return null;
    let hasLeft = false;
    const encoder = new TextEncoder();
    return new ReadableStream({
      start: async (controller) => {
        while (note === "running" && !outOfTime.aborted && !hasLeft) {
          controller.enqueue(encoder.encode("\n"));
          await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS));
          note = await this.readNote();
        }
        const reply = note && note !== "running" ? await this.readPieces(note.pieces) : null;
        if (!hasLeft) {
          controller.enqueue(reply ?? encoder.encode(ifLost));
          controller.close();
        }
      },
      cancel: () => {
        hasLeft = true;
      },
    });
  }

  stop(): Promise<void> {
    return this.write(":stopped", true);
  }

  async isStopped(): Promise<boolean> {
    return (await this.read(":stopped")) === true;
  }

  private async readNote() {
    return noteSchema.safeParse(await this.read("")).data ?? null;
  }

  private async readPieces(count: number): Promise<Uint8Array | null> {
    const pieces = await Promise.all(Array.from({ length: count }, (_, index) => this.read(`:${index}`)));
    const texts = z.array(z.string()).safeParse(pieces);
    return texts.success ? Buffer.concat(texts.data.map((piece) => Buffer.from(piece, "base64"))) : null;
  }

  // The reply itself never depends on its copy, so a problem with the cache only gets logged.
  private async write(part: string, value: unknown): Promise<void> {
    try {
      await this.cache.set(this.key + part, value, { ttl: KEPT_SECONDS });
    } catch (error) {
      console.error("A copy of a reply could not be kept:", error);
    }
  }

  private async read(part: string): Promise<unknown> {
    try {
      return await this.cache.get(this.key + part);
    } catch (error) {
      console.error("A copy of a reply could not be read:", error);
      return null;
    }
  }
}
