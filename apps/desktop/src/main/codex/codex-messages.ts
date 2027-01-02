import type { LanguageModel } from "ai";

import { TOOL_NAMESPACE } from "./codex-config";

export type CodexModel = Extract<LanguageModel, { specificationVersion: "v4" }>;
export type CallOptions = Parameters<CodexModel["doStream"]>[0];
type StreamResult = Awaited<ReturnType<CodexModel["doStream"]>>;
export type StreamPart = StreamResult["stream"] extends ReadableStream<infer Part> ? Part : never;

type Message = CallOptions["prompt"][number];
type FilePart = Extract<Extract<Message, { role: "user" }>["content"][number], { type: "file" }>;
type ToolResult = Extract<Extract<Message, { role: "tool" }>["content"][number], { type: "tool-result" }>;

/** One entry of a conversation, as OpenAI's Responses API has it. */
export type HistoryItem =
  | { type: "message"; role: string; content: object[] }
  | { type: "function_call"; name: string; namespace: string; arguments: string; call_id: string }
  | { type: "function_call_output"; call_id: string; output: string };

export interface CodexRequest {
  instructions: string;
  /** Everything up to the last message. */
  history: HistoryItem[];
  /** The last message. In chat that is the state of the song, which the next request replaces. */
  input: object[];
  tools: object[];
  outputSchema?: object;
}

function toDataUrl({ data, mediaType }: FilePart): string {
  if (data.type === "url") return data.url.toString();
  if (data.type !== "data") throw new Error(`Codex can't read a file of type ${mediaType}.`);
  const base64 = typeof data.data === "string" ? data.data : Buffer.from(data.data).toString("base64");
  return `data:${mediaType};base64,${base64}`;
}

export const textMessage = (role: "user" | "assistant" | "developer", text: string): HistoryItem => ({
  type: "message",
  role,
  content: [{ type: role === "assistant" ? "output_text" : "input_text", text }],
});

export const toolCall = (name: string, call_id: string, args: string): HistoryItem => ({
  type: "function_call",
  name,
  namespace: TOOL_NAMESPACE,
  arguments: args,
  call_id,
});

function readResult({ output }: ToolResult): string {
  switch (output.type) {
    case "text":
    case "error-text":
      return output.value;
    case "execution-denied":
      return output.reason ?? "The user did not allow this.";
    default:
      return JSON.stringify(output.value);
  }
}

function toHistory(message: Message): HistoryItem[] {
  switch (message.role) {
    case "system":
      return [textMessage("developer", message.content)];
    case "user":
      return [
        {
          type: "message",
          role: "user",
          content: message.content.map((part) =>
            part.type === "text"
              ? { type: "input_text", text: part.text }
              : { type: "input_image", image_url: toDataUrl(part), detail: "high" },
          ),
        },
      ];
    case "assistant":
      return message.content.flatMap((part): HistoryItem[] => {
        if (part.type === "text") return part.text.trim() ? [textMessage("assistant", part.text)] : [];
        if (part.type !== "tool-call") return [];
        return [toolCall(part.toolName, part.toolCallId, JSON.stringify(part.input))];
      });
    case "tool":
      return message.content.flatMap((part): HistoryItem[] =>
        part.type === "tool-result"
          ? [{ type: "function_call_output", call_id: part.toolCallId, output: readResult(part) }]
          : [],
      );
  }
}

function toInput(message: Message | undefined): object[] {
  if (message?.role !== "user") throw new Error("A request to Codex has to end with a message of the user.");
  return message.content.map((part) => {
    if (part.type === "text") return { type: "text", text: part.text, text_elements: [] };
    return { type: part.mediaType.startsWith("audio/") ? "audio" : "image", url: toDataUrl(part) };
  });
}

export function readRequest({ prompt, tools = [], responseFormat }: CallOptions): CodexRequest {
  const [first, ...rest] = prompt;
  const messages = first?.role === "system" ? rest : prompt;
  return {
    instructions: first?.role === "system" ? first.content : "",
    history: messages.slice(0, -1).flatMap(toHistory),
    input: toInput(messages.at(-1)),
    tools: tools.flatMap((tool) =>
      tool.type === "function"
        ? [{ type: "function", name: tool.name, description: tool.description ?? "", inputSchema: tool.inputSchema }]
        : [],
    ),
    ...(responseFormat?.type === "json" && { outputSchema: responseFormat.schema }),
  };
}

/** Tells whether two items are the same. The app may tidy up what a tool was asked, so only its id counts. */
export function itemKey(item: HistoryItem): string {
  return "call_id" in item ? `${item.type} ${item.call_id}` : JSON.stringify(item);
}
