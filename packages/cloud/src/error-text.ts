/** In Chrome and Node the stack starts with the message, which can have lines that look like places in code. */
function withoutMessage(stack: string, message: string): string {
  const at = message ? stack.indexOf(message) : -1;
  const isAtStart = at >= 0 && /^(?:[^\n]*: )?$/.test(stack.slice(0, at));
  return isAtStart ? stack.slice(at + message.length) : stack;
}

/** An error as text, so that a page can hand it to the process that reports it. */
export interface ErrorText {
  name: string;
  message: string;
  /** Without the message, which some browsers put before it. */
  stack: string;
}

export function errorText({ name, message, stack }: Error): ErrorText {
  const words = String(message);
  return {
    name: String(name).slice(0, 200),
    message: words.slice(0, 10_000),
    stack: withoutMessage(String(stack ?? ""), words).slice(0, 50_000),
  };
}
