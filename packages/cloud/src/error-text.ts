/** An error as text, so that a page can hand it to the process that reports it. */
export interface ErrorText {
  name: string;
  message: string;
  stack: string;
}

export function errorText({ name, message, stack }: Error): ErrorText {
  return {
    name: String(name).slice(0, 200),
    message: String(message).slice(0, 10_000),
    stack: String(stack ?? "").slice(0, 50_000),
  };
}
