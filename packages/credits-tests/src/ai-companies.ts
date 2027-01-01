import { Readable } from "node:stream";

import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { APICallError, type LanguageModel } from "ai";

/** What a stand-in model answers with. */
export interface ModelReply {
  thinking?: string;
  text?: string;
  calls?: { name: string; input: object }[];
  /** Holds the answer back in the middle of its last tool call, until this resolves. */
  pauseInCall?: Promise<void>;
  /** The connection breaks after the thinking and the text. */
  breaksOff?: boolean;
}

type Json = Record<string, unknown>;
type Company = "openai" | "anthropic" | "google";

/** A model's notes to itself. The company only takes back its own. */
const notes = (company: Company, thinking = "") =>
  Buffer.from(`${company} thought: ${thinking}`).toString("base64");
const isOwnNotes = (company: Company, text: unknown) =>
  Buffer.from(String(text), "base64").toString().startsWith(`${company} thought: `);

class Refused extends Error {}
function check(isFine: boolean, message: string): asserts isFine {
  if (!isFine) throw new Refused(message);
}
const list = (value: unknown) => (Array.isArray(value) ? value : []) as Json[];
const count = (value: unknown, key: string): number =>
  value && typeof value === "object"
    ? Object.entries(value).reduce((sum, [name, inner]) => sum + (name === key ? 1 : 0) + count(inner, key), 0)
    : 0;

/** https://platform.claude.com/docs/en/api/messages */
function checkClaudeRequest(body: Json) {
  check(count(body, "cache_control") <= 4, "A maximum of 4 blocks with cache_control may be provided.");
  const messages = list(body.messages);
  let open: string[] = [];
  const tools = list(body.tools);
  for (const [index, { role, content }] of messages.entries()) {
    const at = `messages.${index}`;
    const blocks = list(content);
    // https://platform.claude.com/docs/en/build-with-claude/mid-conversation-system-messages
    if (role === "system") {
      const next = messages[index + 1]?.role ?? "assistant";
      check(messages[index - 1]?.role === "user" && next === "assistant", `${at}: a system message can't be here`);
      for (const { tool } of blocks.filter(({ type }) => type === "tool_addition")) {
        check(tools.some(({ name }) => name === (tool as Json).name), `${at}: tool_reference_unresolved`);
      }
      continue;
    }
    check(blocks.length > 0, `${at}: messages must have non-empty content`);
    for (const { type, text } of blocks) {
      check(type !== "text" || String(text).trim() !== "", `${at}: text content blocks must be non-empty`);
    }
    const results = blocks.filter(({ type }) => type === "tool_result").map((block) => String(block.tool_use_id));
    check(
      open.every((id) => results.includes(id)),
      `${at}: tool_use ids were found without tool_result blocks immediately after`,
    );
    check(results.every((id) => open.includes(id)), `${at}: unexpected tool_use_id found in tool_result blocks`);
    open = blocks.filter(({ type }) => type === "tool_use").map(({ id }) => String(id));
    if (role !== "assistant") continue;
    for (const { type, signature } of blocks) {
      check(type !== "thinking" || isOwnNotes("anthropic", signature), `${at}: Invalid signature in thinking block`);
    }
  }
  const last = messages.findLast(({ role }) => role !== "system");
  check(open.length === 0 && last?.role === "user", "The conversation must end with a user message.");
}

/** https://developers.openai.com/api/reference/resources/responses */
function checkOpenAiRequest(body: Json) {
  check(body.store === false, "This stand-in stores nothing.");
  const choice = body.tool_choice as Json | undefined;
  if (choice?.type === "allowed_tools") {
    const names = list(body.tools).map(({ name }) => name);
    check(list(choice.tools).every(({ name }) => names.includes(name)), "An allowed tool is not in tools.");
  }
  const items = list(body.input);
  const calls = new Set<unknown>();
  const answered = new Set<unknown>();
  for (const item of items) {
    if (item.type === "item_reference") throw new Refused(`Item with id '${item.id}' not found.`);
    if (item.type === "reasoning") {
      check(isOwnNotes("openai", item.encrypted_content), "The encrypted content could not be verified.");
    }
    if (item.type === "function_call") calls.add(item.call_id);
    if (item.type === "function_call_output") {
      check(calls.has(item.call_id), `No tool call found for function call output with call_id ${item.call_id}.`);
      answered.add(item.call_id);
    }
  }
  for (const id of calls) check(answered.has(id), `No tool output found for function call ${id}.`);
}

/** Google's documented stand-in for the signature of a call that another model made. */
const NO_SIGNATURE = "skip_thought_signature_validator";

/** https://ai.google.dev/api/generate-content */
function checkGeminiRequest(body: Json) {
  const contents = list(body.contents);
  check(contents[0]?.role === "user", "Please ensure that the conversation starts with a user turn.");
  for (const [index, { role, parts }] of contents.entries()) {
    check(list(parts).length > 0, `contents[${index}].parts must not be empty`);
    if (role !== "model") continue;
    const calls = list(parts).filter((part) => part.functionCall);
    const results = list(contents[index + 1]?.parts).filter((part) => part.functionResponse);
    check(
      calls.length === 0 || calls.length === results.length,
      "The number of function response parts must equal the number of function call parts.",
    );
    const signature = calls[0]?.thoughtSignature;
    check(
      calls.length === 0 || signature === NO_SIGNATURE || isOwnNotes("google", signature),
      "Function call is missing a thought_signature.",
    );
  }
}

function events(parts: AsyncIterable<Json>): Response {
  async function* lines() {
    for await (const part of parts) yield new TextEncoder().encode(`data: ${JSON.stringify(part)}\n\n`);
  }
  return new Response(Readable.toWeb(Readable.from(lines())) as ReadableStream, {
    headers: { "content-type": "text/event-stream" },
  });
}

let callCount = 0;
const newCallId = (start: string) => `${start}_${(callCount += 1)}`;

async function* claudeAnswer({ thinking, text, calls = [], pauseInCall, breaksOff }: ModelReply) {
  yield { type: "message_start", message: { id: "msg_1", model: "claude", role: "assistant", usage: { input_tokens: 9_000 } } };
  let index = 0;
  const block = (type: string, more: object) => ({ type: "content_block_start", index, content_block: { type, ...more } });
  const delta = (type: string, more: object) => ({ type: "content_block_delta", index, delta: { type, ...more } });
  if (thinking !== undefined) {
    yield block("thinking", { thinking: "" });
    if (thinking) yield delta("thinking_delta", { thinking });
    yield delta("signature_delta", { signature: notes("anthropic", thinking) });
    yield { type: "content_block_stop", index: index++ };
  }
  if (text) {
    yield block("text", { text: "" });
    yield delta("text_delta", { text });
    yield { type: "content_block_stop", index: index++ };
  }
  if (breaksOff) throw new TypeError("terminated");
  for (const [at, { name, input }] of calls.entries()) {
    yield block("tool_use", { id: newCallId("toolu"), name, input: {} });
    const json = JSON.stringify(input);
    yield delta("input_json_delta", { partial_json: json.slice(0, 1) });
    if (at === calls.length - 1) await pauseInCall;
    yield delta("input_json_delta", { partial_json: json.slice(1) });
    yield { type: "content_block_stop", index: index++ };
  }
  yield { type: "message_delta", delta: { stop_reason: calls.length ? "tool_use" : "end_turn" }, usage: { output_tokens: 100 } };
  yield { type: "message_stop" };
}

async function* openAiAnswer({ thinking, text, calls = [], pauseInCall, breaksOff }: ModelReply) {
  yield { type: "response.created", response: { id: "resp_1", created_at: 1, model: "gpt" } };
  let output_index = 0;
  if (thinking !== undefined) {
    const item = { type: "reasoning", id: newCallId("rs"), summary: [] };
    yield { type: "response.output_item.added", output_index, item };
    yield { type: "response.output_item.done", output_index: output_index++, item: { ...item, encrypted_content: notes("openai", thinking) } };
  }
  if (text) {
    const item = { type: "message", id: newCallId("msg"), phase: calls.length ? "commentary" : "final_answer" };
    yield { type: "response.output_item.added", output_index, item };
    yield { type: "response.output_text.delta", item_id: item.id, output_index, delta: text };
    yield { type: "response.output_item.done", output_index: output_index++, item };
  }
  if (breaksOff) throw new TypeError("terminated");
  for (const [at, { name, input }] of calls.entries()) {
    const item = { type: "function_call", id: newCallId("fc"), call_id: newCallId("call"), name, arguments: "" };
    const json = JSON.stringify(input);
    yield { type: "response.output_item.added", output_index, item };
    yield { type: "response.function_call_arguments.delta", item_id: item.id, output_index, delta: json.slice(0, 1) };
    if (at === calls.length - 1) await pauseInCall;
    yield { type: "response.function_call_arguments.delta", item_id: item.id, output_index, delta: json.slice(1) };
    yield { type: "response.output_item.done", output_index: output_index++, item: { ...item, arguments: json, status: "completed" } };
  }
  yield { type: "response.completed", response: { usage: { input_tokens: 9_000, output_tokens: 100 } } };
}

/** Gemini sends a call in one piece, so a pause comes before it. */
async function* geminiAnswer({ thinking, text, calls = [], pauseInCall, breaksOff }: ModelReply) {
  const chunk = (parts: Json[], more: Json = {}) => ({ candidates: [{ content: { role: "model", parts }, ...more }] });
  const thoughtSignature = notes("google", thinking);
  if (thinking) yield chunk([{ text: thinking, thought: true }]);
  if (text) yield chunk([{ text, ...(calls.length === 0 && { thoughtSignature }) }]);
  if (breaksOff) throw new TypeError("terminated");
  await pauseInCall;
  // Of several calls at once, only the first is signed.
  if (calls.length) {
    yield chunk(calls.map(({ name, input }, index) => ({ functionCall: { name, args: input }, ...(index === 0 && { thoughtSignature }) })));
  }
  yield {
    ...chunk([], { finishReason: "STOP" }),
    usageMetadata: { promptTokenCount: 9_000, candidatesTokenCount: 100, totalTokenCount: 9_100 },
  };
}

const COMPANIES = {
  anthropic: {
    checkRequest: checkClaudeRequest,
    answer: claudeAnswer,
    model: (id: string, send: typeof fetch): LanguageModel => createAnthropic({ apiKey: "key", fetch: send })(id.replace(/(\d)\.(\d)/, "$1-$2")),
  },
  openai: {
    checkRequest: checkOpenAiRequest,
    answer: openAiAnswer,
    model: (id: string, send: typeof fetch): LanguageModel => createOpenAI({ apiKey: "key", fetch: send })(id),
  },
  google: {
    checkRequest: checkGeminiRequest,
    answer: geminiAnswer,
    model: (id: string, send: typeof fetch): LanguageModel => createGoogle({ apiKey: "key", fetch: send })(id),
  },
};

/** The Gateway gets an address as text. */
const reviveUrls = (key: string, value: unknown) =>
  key === "data" && (value as Json | null)?.type === "url" ? { type: "url", url: new URL(String((value as Json).url)) } : value;

/**
 * Stands in for Vercel's AI Gateway and the companies behind it. It hands each request to the company's own
 * AI SDK provider, as the Gateway does, and refuses what the company would refuse.
 */
export class StandInGateway {
  /** What the models answer, one after the other. */
  replies: ModelReply[] = [];
  /** What reached a company, newest last. */
  readonly asked: { model: string; body: Json }[] = [];
  /** Why a company refused a request. */
  readonly refusals: string[] = [];

  async answer(request: Request): Promise<Response> {
    const gatewayId = request.headers.get("ai-language-model-id") ?? "";
    const [name, id] = gatewayId.split("/") as [Company, string];
    const company = COMPANIES[name];
    const send: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as Json;
      this.asked.push({ model: gatewayId, body });
      try {
        company.checkRequest(body);
      } catch (error) {
        const { message } = error as Error;
        this.refusals.push(message);
        return Response.json({ error: { message, type: "invalid_request_error", code: null } }, { status: 400 });
      }
      const reply = this.replies.shift();
      if (!reply) throw new Error("The stand-in model has nothing left to say.");
      return events(company.answer(reply));
    };
    const model = company.model(id, send);
    if (typeof model === "string" || model.specificationVersion !== "v4") throw new Error("Unexpected model");
    try {
      const { stream } = await model.doStream(JSON.parse(await request.text(), reviveUrls));
      return events(stream as unknown as AsyncIterable<Json>);
    } catch (error) {
      const status = APICallError.isInstance(error) ? (error.statusCode ?? 500) : 500;
      return Response.json({ error: { message: (error as Error).message, type: "invalid_request_error" } }, { status });
    }
  }
}
