import {
  createDefaultStackParser,
  createStackParser,
  nodeStackLineParser,
  type Exception,
  type StackFrame,
} from "@posthog/core/error-tracking";
import { z } from "zod";

import { errorText, type ErrorText } from "./error-text";

const MAX_CAUSES = 4;
const MAX_MESSAGE_LENGTH = 200;

/** What a page may send. */
export const errorTextSchema = z.object({
  name: z.string().max(200),
  message: z.string().max(10_000),
  stack: z.string().max(50_000),
});

/** `browser` is for a page of the app too. */
export type ErrorPlace = "browser" | "node";

const parseStack = {
  browser: createDefaultStackParser(),
  node: createStackParser("node:javascript", nodeStackLineParser),
};

/** Where our own code is, in the packaged app and on the website. What comes before it can name a person. */
const OWN_CODE = /^.*\/(?:app\.asar|_next|\.next)\//;
const NODE_CODE = /^(?:node|electron):/;
/** A name in code. Anything else could be someone's text. */
const CODE_NAME = /^[\w$.<>#[\] ]{1,200}$/;

/**
 * Quotes, addresses, folders and lists hold what people wrote or named. A message is ours up to
 * the first of them, and nothing says where such a part ends, so the rest goes too.
 */
const PRIVATE_PART = /(?:^|[\s(=:,])(?:["'`“”‘’«[{]|~?[/\\]|[a-z]:[\\/]|[a-z][a-z\d+.-]*:\/\/)|\S+@|["“”«`{]/i;
/** Electron puts it before an error that crossed from the main process to the page. */
const CROSSED_OVER = /^(?:Uncaught )?(?:Error invoking remote method '[^']*': )?/;

function cleanMessage(message: string): string {
  const [line] = message.replace(CROSSED_OVER, "").split("\n");
  const start = line.search(PRIVATE_PART);
  const kept = start < 0 ? line : `${line.slice(0, start).trimEnd()} […]`;
  return kept.trim().slice(0, MAX_MESSAGE_LENGTH);
}

function cleanFrame({ platform, filename = "", function: name = "", lineno, colno }: StackFrame): StackFrame {
  const isOurs = OWN_CODE.test(filename);
  return {
    platform,
    filename: isOurs ? filename.replace(OWN_CODE, "").replace(/[?#].*$/, "") : NODE_CODE.test(filename) ? filename : "other",
    function: CODE_NAME.test(name) ? name : "?",
    lineno,
    colno,
    in_app: isOurs,
  };
}

/** The stack starts with the message, which can have lines that look like places in code. */
function withoutMessage({ message, stack }: ErrorText): string {
  const at = message ? stack.indexOf(message) : -1;
  return at < 0 ? stack : stack.slice(at + message.length);
}

function describe(text: ErrorText, place: ErrorPlace): Exception {
  const frames = parseStack[place](withoutMessage(text)).map(cleanFrame);
  return {
    type: /^\w{1,80}$/.test(text.name) ? text.name : "Error",
    value: cleanMessage(text.message),
    ...(frames.length > 0 && { stacktrace: { type: "raw", frames } }),
  };
}

function causesOf(error: Error): Error[] {
  const chain = [error];
  while (chain.length <= MAX_CAUSES) {
    const { cause } = chain[chain.length - 1];
    if (!(cause instanceof Error) || chain.includes(cause)) break;
    chain.push(cause);
  }
  return chain;
}

/**
 * What PostHog's error tracking needs, as the properties of an `$exception` event. It leaves out
 * the words of songs and chats, file names and folders, which error messages can repeat.
 */
export function describeError(error: Error | ErrorText, place: ErrorPlace, isHandled = false) {
  const texts = error instanceof Error ? causesOf(error).map(errorText) : [error];
  return {
    $exception_level: "error",
    $exception_list: texts.map((text, index) => ({
      ...describe(text, place),
      mechanism: { type: index === 0 ? "generic" : "chained", handled: isHandled, synthetic: false },
    })),
  };
}

/** Whether any of our own code was running. Browser extensions fail in a page too. */
export function isOurError({ $exception_list }: ReturnType<typeof describeError>): boolean {
  return $exception_list.some(({ stacktrace }) => stacktrace?.frames?.some(({ in_app }) => in_app));
}
