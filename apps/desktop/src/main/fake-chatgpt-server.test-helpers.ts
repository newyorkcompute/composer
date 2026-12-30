import { createHash, generateKeyPairSync, sign } from "node:crypto";
import http from "node:http";

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** OpenAI's sign-in, model list and chat, as far as Composer uses them on a ChatGPT plan. */
export async function startFakeChatGpt() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const state = {
    /** What the sign-in page lets Composer do. */
    scope: "openid email offline_access resource.invoke chatgpt.tokens.use.direct",
    declines: false,
    subject: "user-1",
    audience: null as string | null,
    /** Answers a chat request with this instead of a reply. */
    chatError: null as { status: number; code: string } | null,
    revokeStatus: 200,
    accessToken: "",
    refreshToken: "",
    expiresIn: 3600,
    authorizations: [] as Record<string, string>[],
    renewals: 0,
    revoked: [] as string[],
    chats: [] as Record<string, unknown>[],
  };
  let issued = 0;
  let nonce = "";
  let challenge = "";

  const tokens = () => {
    issued += 1;
    state.accessToken = `access-${issued}`;
    state.refreshToken = `refresh-${issued}`;
    const signed = `${encode({ alg: "RS256", kid: "key" })}.${encode({
      iss: origin(),
      aud: state.audience ?? "oaiapp_1",
      sub: state.subject,
      email: "ana@example.com",
      nonce,
      exp: Date.now() / 1000 + 3600,
    })}`;
    return {
      access_token: state.accessToken,
      refresh_token: state.refreshToken,
      id_token: `${signed}.${sign("RSA-SHA256", Buffer.from(signed), privateKey).toString("base64url")}`,
      expires_in: state.expiresIn,
      token_type: "Bearer",
      scope: state.scope,
    };
  };

  const handle = async (request: http.IncomingMessage, response: http.ServerResponse) => {
    const url = new URL(request.url ?? "/", origin());
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks).toString();
    const json = (status: number, value: unknown) =>
      response
        .writeHead(status, { "content-type": "application/json" })
        .end(JSON.stringify(value));

    switch (url.pathname) {
      case "/.well-known/openid-configuration":
        return json(200, { issuer: origin(), revocation_endpoint: `${origin()}/revoke` });
      case "/.well-known/jwks.json":
        return json(200, { keys: [{ ...publicKey.export({ format: "jwk" }), kid: "key" }] });
      case "/api/accounts/authorize": {
        const asked = Object.fromEntries(url.searchParams);
        state.authorizations.push(asked);
        nonce = asked.nonce ?? "";
        challenge = asked.code_challenge ?? "";
        const back = new URL(asked.redirect_uri!);
        back.search = new URLSearchParams(
          state.declines
            ? { error: "access_denied", state: asked.state! }
            : { code: "the-code", state: asked.state!, scope: state.scope, client_id: "oaiapp_1" },
        ).toString();
        return response.writeHead(302, { location: back.toString() }).end();
      }
      case "/api/accounts/oauth/token": {
        const form = new URLSearchParams(body);
        const proof = createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
        const isRenewal = form.get("grant_type") === "refresh_token";
        if (isRenewal) state.renewals += 1;
        const isGood =
          form.get("client_id") === "oaiapp_1" &&
          (isRenewal
            ? form.get("refresh_token") === state.refreshToken
            : form.get("code") === "the-code" && proof === challenge);
        return isGood ? json(200, tokens()) : json(400, { error: "invalid_grant" });
      }
      case "/revoke":
        state.revoked.push(new URLSearchParams(body).get("token") ?? "");
        return response.writeHead(state.revokeStatus).end();
    }

    if (request.headers.authorization !== `Bearer ${state.accessToken}`) {
      return json(401, { detail: "Not accepted" });
    }
    if (url.pathname === "/v1/models") {
      return json(200, {
        models: [
          { slug: "gpt-7-new", display_name: "GPT-7 New", visibility: "list" },
          { slug: "gpt-6.2-sol", display_name: "GPT-6.2-Sol", visibility: "list" },
          { slug: "gpt-hidden", display_name: "Hidden", visibility: "hide" },
        ],
      });
    }
    if (url.pathname !== "/v1/responses") return response.writeHead(404).end();
    state.chats.push(JSON.parse(body));
    if (state.chatError) {
      const { status, code } = state.chatError;
      return json(status, { error: { message: "No.", code } });
    }
    const message = {
      type: "message",
      id: "msg_1",
      role: "assistant",
      status: "completed",
      content: [{ type: "output_text", text: "Hello from your plan.", annotations: [] }],
    };
    const base = { id: "resp_1", created_at: 1, model: "gpt-6.2-sol" };
    response.writeHead(200, { "content-type": "text/event-stream" });
    for (const event of [
      { type: "response.created", response: base },
      { type: "response.output_item.added", output_index: 0, item: { ...message, content: [] } },
      {
        type: "response.output_text.delta",
        item_id: "msg_1",
        output_index: 0,
        content_index: 0,
        delta: "Hello from your plan.",
      },
      { type: "response.output_item.done", output_index: 0, item: message },
      {
        type: "response.completed",
        response: { ...base, output: [message], usage: { input_tokens: 10, output_tokens: 5 } },
      },
    ]) {
      response.write(`data: ${JSON.stringify(event)}\n\n`);
    }
    response.end();
  };

  const server = http.createServer((request, response) => void handle(request, response));
  const origin = () => {
    const address = server.address();
    return `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  };
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    url: origin(),
    state,
    stop: () => {
      server.closeAllConnections();
      return new Promise<void>((done) => server.close(() => done()));
    },
  };
}
