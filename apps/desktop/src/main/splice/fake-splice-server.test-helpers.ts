import { createHash } from "node:crypto";
import http from "node:http";

/** Copied from a real answer of Splice's search. */
export const SPLICE_SEARCH_ANSWER = `## Search results for: "dusty drum loop, 90 BPM"
Showing 2 of 50902 total results

### 1. TRKTRN_Drum_Loop_90_Dusty_Top.wav
BPM: 90 | Duration: 10.7s | Type: loop
**Pack:** Traktrain
**Tags:** drums, tops, lo-fi hip hop
**Link:** https://splice.com/sounds/sample/f4ac75b381b15646f71475c55179ba8c22550c5d5eef66cef0ecc9aa4110ae7d/trktrn-drum-loop-90-dusty-top-wav
**Asset UUID:** acceda74-af55-443a-ae22-5b56172fca3e

### 2. KSHMR_Punchy_Kick_08__D#_.wav
Key: d# | Duration: 0.5s | Type: oneshot
**Pack:** Dharma Studio
**Tags:** drums, kicks, edm, kshmr, punchy
**Link:** https://splice.com/sounds/sample/39d355ef0afde6e230fd6739129764da84e3b4bae61cd6530d7b0defe8deedbc/kshmr-punchy-kick-08-d-wav
**Asset UUID:** 1468de56-1017-408b-933b-60ea5b024f3e

More results are available: call describe_a_sound again with the same arguments and page=2.

Next steps you can offer the user: find_similar_sounds finds more sounds like any sample above, and find_compatible_sounds finds samples that fit in key with ones the user picks.
`;

export type FakeToolAnswer = { text: string; isError?: boolean };

/** Splice's sign-in and tool calls, as far as Composer uses them. */
export async function startFakeSplice(
  answer: (tool: string, input: Record<string, unknown>) => FakeToolAnswer,
) {
  const state = {
    accessToken: "token-1",
    refreshToken: "refresh-1",
    calls: [] as { tool: string; input: Record<string, unknown> }[],
  };
  let challenge = "";

  const handle = async (request: http.IncomingMessage, response: http.ServerResponse) => {
    const origin = `http://127.0.0.1:${port()}`;
    const url = new URL(request.url ?? "/", origin);
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks).toString();
    const json = (status: number, value: unknown, headers = {}) =>
      response
        .writeHead(status, { "content-type": "application/json", ...headers })
        .end(JSON.stringify(value));

    if (url.pathname === "/.well-known/oauth-protected-resource") {
      return json(200, { resource: `${origin}/mcp`, authorization_servers: [origin] });
    }
    if (url.pathname === "/.well-known/oauth-authorization-server") {
      return json(200, {
        issuer: origin,
        authorization_endpoint: `${origin}/oauth/authorize`,
        token_endpoint: `${origin}/oauth/token`,
        registration_endpoint: `${origin}/oauth/register`,
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code", "refresh_token"],
        token_endpoint_auth_methods_supported: ["none"],
        code_challenge_methods_supported: ["S256"],
      });
    }
    if (url.pathname === "/oauth/register") {
      return json(201, { ...JSON.parse(body), client_id: "composer-client" });
    }
    if (url.pathname === "/oauth/authorize") {
      challenge = url.searchParams.get("code_challenge") ?? "";
      const back = new URL(url.searchParams.get("redirect_uri")!);
      back.searchParams.set("code", "the-code");
      back.searchParams.set("state", url.searchParams.get("state") ?? "");
      return response.writeHead(302, { location: back.toString() }).end();
    }
    if (url.pathname === "/oauth/token") {
      const form = new URLSearchParams(body);
      const proof = createHash("sha256")
        .update(form.get("code_verifier") ?? "")
        .digest("base64url");
      const allowed =
        form.get("grant_type") === "refresh_token"
          ? form.get("refresh_token") === state.refreshToken
          : form.get("code") === "the-code" && proof === challenge;
      if (!allowed) return json(400, { error: "invalid_grant" });
      return json(200, {
        access_token: state.accessToken,
        refresh_token: state.refreshToken,
        token_type: "Bearer",
      });
    }
    if (url.pathname !== "/mcp") return response.writeHead(404).end();
    if (request.headers.authorization !== `Bearer ${state.accessToken}`) {
      return json(401, { error: "invalid_token" }, { "www-authenticate": "Bearer" });
    }
    if (request.method !== "POST") return response.writeHead(405).end();
    const message = JSON.parse(body);
    if (message.id === undefined) return response.writeHead(202).end();
    const reply = (result: unknown) => json(200, { jsonrpc: "2.0", id: message.id, result });
    if (message.method === "initialize") {
      return reply({
        protocolVersion: message.params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: "Fake Splice", version: "1" },
      });
    }
    if (message.method === "tools/call") {
      const { name, arguments: input } = message.params;
      state.calls.push({ tool: name, input });
      const { text, isError } = answer(name, input);
      return reply({ content: [{ type: "text", text }], isError: isError ?? false });
    }
    return json(200, {
      jsonrpc: "2.0",
      id: message.id,
      error: { code: -32601, message: "Method not found" },
    });
  };
  const server = http.createServer((request, response) => void handle(request, response));
  const port = () => {
    const address = server.address();
    return typeof address === "object" && address ? address.port : 0;
  };
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    url: `http://127.0.0.1:${port()}/mcp`,
    state,
    stop: () => {
      server.closeAllConnections();
      return new Promise<void>((done) => server.close(() => done()));
    },
  };
}
