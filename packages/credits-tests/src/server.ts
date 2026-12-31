import { POST as chat } from "@/app/api/ai/chat/route";
import { GET as credits } from "@/app/api/ai/credits/route";
import { POST as dictation } from "@/app/api/ai/dictation/route";
import { DELETE as stopMusic, GET as musicAgain, POST as music } from "@/app/api/ai/music/route";
import type { TestLedger } from "@/lib/ai/test-server.test-helpers";

import { StandInGateway } from "./ai-companies";

export const SERVER_URL = "https://composer.test";

/** What the server goes on with after its answer. */
export const background: Promise<unknown>[] = [];

const SONG = Buffer.from("a song").toString("base64");

type Route = (request: Request) => Promise<Response>;
const ROUTES: Record<string, Route | undefined> = {
  "POST /api/ai/chat": chat,
  "GET /api/ai/credits": credits,
  "POST /api/ai/dictation": dictation,
  "POST /api/ai/music": music,
  "GET /api/ai/music": musicAgain,
  "DELETE /api/ai/music": stopMusic,
};

/** The website's own API routes, with stand-ins for the companies that they ask. */
class TestServer {
  ledger!: TestLedger;
  account = "";
  gateway = new StandInGateway();
  /** What reached Google's music model. */
  lyriaRequests: Record<string, unknown>[] = [];
  /** Google has forgotten its versions of the songs. */
  hasLyriaForgotten = false;

  async reset(ledger: TestLedger): Promise<void> {
    this.ledger = ledger;
    this.account = await ledger.reset({ credits: 100_000 });
    this.gateway = new StandInGateway();
    this.lyriaRequests = [];
    this.hasLyriaForgotten = false;
  }

  /** Answers a request from the app. */
  async answer(request: Request): Promise<Response> {
    request.headers.set("x-real-ip", "203.0.113.7");
    const route = ROUTES[`${request.method} ${new URL(request.url).pathname}`];
    return route ? route(request) : new Response(null, { status: 404 });
  }

  /** The server's own requests to others. Nothing leaves this computer. */
  readonly sendOut: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const { hostname, pathname } = new URL(request.url);
    if (hostname === "generativelanguage.googleapis.com") return this.answerAsLyria(await request.json());
    if (hostname === "ai-gateway.vercel.sh") {
      if (pathname.endsWith("/language-model")) return this.gateway.answer(request);
      if (pathname.endsWith("/transcription-model")) return Response.json({ text: "Mute the lead." });
      if (pathname.endsWith("/speech-model")) return Response.json({ audio: SONG });
    }
    throw new Error(`A test tried to reach ${hostname}${pathname}`);
  };

  private answerAsLyria(body: Record<string, unknown>): Response {
    this.lyriaRequests.push(body);
    if (this.hasLyriaForgotten && body.previous_interaction_id) {
      return Response.json({ error: { message: "Not found" } }, { status: 403 });
    }
    return Response.json({
      id: `song-${this.lyriaRequests.length}`,
      steps: [{ type: "model_output", content: [{ type: "audio", mime_type: "audio/wav", data: SONG }] }],
    });
  }
}

export const server = new TestServer();
