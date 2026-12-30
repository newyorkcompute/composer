import { auth, createMCPClient, UnauthorizedError, type MCPClient } from "@ai-sdk/mcp";

import { detectAudioSignature } from "../../shared/import-file-signatures";
import { extensionOf } from "../../shared/import-file-types";
import { assertImportFileSize } from "../../shared/import-limits";
import {
  SPLICE_PLANS_PAGE,
  type SpliceNeedsPlan,
  type SpliceSearchRequest,
  type SpliceSearchResult,
  type SpliceSoundRef,
  type SpliceStatus,
} from "../../shared/splice";
import { listenForSignIn } from "../sign-in-listener";
import { parseSpliceDownloadUrl, parseSpliceSearch } from "./parse-splice-results";
import {
  CALLBACK_PATH,
  createSpliceAuthProvider,
  type SpliceCredentialStore,
  SpliceSignInRequiredError,
} from "./splice-oauth";

export const SPLICE_MCP_URL = "https://mcp.splice.com/mcp";
const REQUEST_TIMEOUT_MS = 30_000;

export interface SpliceServiceOptions {
  credentials: SpliceCredentialStore;
  openInBrowser: (url: string) => Promise<void>;
  serverUrl?: string;
}

/** Searches and downloads from Splice with the person's own account. */
export class SpliceService {
  private readonly serverUrl: string;
  private client: Promise<MCPClient> | null = null;
  private signIn: AbortController | null = null;

  constructor(private readonly options: SpliceServiceOptions) {
    this.serverUrl = options.serverUrl ?? SPLICE_MCP_URL;
  }

  async getStatus(): Promise<SpliceStatus> {
    const { tokens } = await this.options.credentials.load();
    return { connected: tokens !== undefined };
  }

  /** Signs in through the browser. A second call replaces the first. */
  async connect(): Promise<SpliceStatus> {
    this.signIn?.abort();
    const signIn = new AbortController();
    this.signIn = signIn;
    const listener = await listenForSignIn({
      service: "Splice",
      path: CALLBACK_PATH,
      signal: signIn.signal,
    });
    try {
      const provider = createSpliceAuthProvider(
        {},
        async (credentials) => {
          if (!signIn.signal.aborted) await this.options.credentials.save(credentials);
        },
        {
          redirectUrl: listener.redirectUrl,
          open: (url) => this.options.openInBrowser(url.toString()),
        },
      );
      await auth(provider, { serverUrl: this.serverUrl });
      const answer = await listener.callback;
      await auth(provider, {
        serverUrl: this.serverUrl,
        authorizationCode: answer.get("code") ?? undefined,
        callbackState: answer.get("state") ?? undefined,
        callbackIssuer: answer.get("iss") ?? undefined,
      }).catch((cause: unknown) => {
        // The library's own message is only the name of its error.
        throw new Error("Splice did not sign you in. Try connecting again.", { cause });
      });
    } finally {
      listener.close();
      if (this.signIn === signIn) this.signIn = null;
    }
    await this.closeClient();
    return this.getStatus();
  }

  cancelConnect(): void {
    this.signIn?.abort();
  }

  async disconnect(): Promise<SpliceStatus> {
    this.cancelConnect();
    await this.closeClient();
    await this.options.credentials.clear();
    return { connected: false };
  }

  async search({ query, kind, page }: SpliceSearchRequest): Promise<SpliceSearchResult> {
    const { text, isError } = await this.askTool("describe_a_sound", {
      query,
      page,
      ...(kind ? { type: kind === "loop" ? "loop" : "oneshot" } : {}),
    });
    if (isError) throw new Error(firstSentence(text) || "Splice could not be searched.");
    return parseSpliceSearch(text);
  }

  /** Splice sends no audio with a search, so listening happens on its own site. */
  openPage(page: string): Promise<void> {
    return this.options.openInBrowser(page);
  }

  /** Costs the person one credit, unless they downloaded the sound before. */
  async download({
    id,
    name,
  }: SpliceSoundRef): Promise<{ name: string; data: Uint8Array } | SpliceNeedsPlan> {
    const { text, isError } = await this.askTool("download_asset", { asset_uuid: id });
    const url = isError ? null : parseSpliceDownloadUrl(text);
    if (!url) {
      if (text.includes(SPLICE_PLANS_PAGE)) return { needsPlan: true };
      throw new Error(`Splice did not send “${name}”. ${firstSentence(text)}`.trim());
    }
    const response = await fetch(url, {
      // The address is https. A redirect could lead to a device on the person's own network.
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`“${name}” could not be downloaded from Splice.`);
    const data = await readSoundFile(response, name);
    return { name: withAudioExtension(name, data), data };
  }

  private async askTool(
    name: string,
    input: Record<string, unknown>,
  ): Promise<{ text: string; isError: boolean }> {
    try {
      const client = await this.openClient();
      const result = await client.callTool({
        name,
        arguments: input,
        options: { timeout: REQUEST_TIMEOUT_MS },
      });
      const parts = Array.isArray(result.content) ? result.content : [];
      const text = parts
        .map((part) => (part.type === "text" && "text" in part ? String(part.text) : ""))
        .join("\n");
      return { text, isError: result.isError === true };
    } catch (error) {
      if (needsSignIn(error)) {
        await this.disconnect();
        throw new SpliceSignInRequiredError();
      }
      // A dropped connection must not be used again.
      await this.closeClient();
      throw error;
    }
  }

  private openClient(): Promise<MCPClient> {
    this.client ??= (async () => {
      const credentials = await this.options.credentials.load();
      if (!credentials.tokens) throw new SpliceSignInRequiredError();
      return createMCPClient({
        clientName: "Composer",
        transport: {
          type: "http",
          url: this.serverUrl,
          authProvider: createSpliceAuthProvider(credentials, (next) =>
            this.options.credentials.save(next),
          ),
        },
      });
    })();
    return this.client;
  }

  private async closeClient(): Promise<void> {
    const client = this.client;
    this.client = null;
    await client?.then((open) => open.close()).catch(() => undefined);
  }
}

function needsSignIn(error: unknown): boolean {
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    if (cause instanceof SpliceSignInRequiredError || cause instanceof UnauthorizedError) return true;
  }
  return false;
}

/** Stops at the import limit, also when the server does not say how much it sends. */
async function readSoundFile(response: Response, name: string): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    assertImportFileSize(size, name);
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

/** Splice writes for an AI assistant: what happened comes first, then what to tell the person. */
const firstSentence = (markdown: string): string =>
  markdown
    .replace(/[*#]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(?<=[.!?]) .*$/, "")
    .slice(0, 300);

function withAudioExtension(name: string, data: Uint8Array): string {
  const extension = detectAudioSignature(data);
  return !extension || extensionOf(name) ? name : `${name}.${extension}`;
}
