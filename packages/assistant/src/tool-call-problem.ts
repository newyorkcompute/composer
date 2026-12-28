import { InvalidToolInputError, NoSuchToolError, TypeValidationError } from "ai";
import { z } from "zod";

const MAX_INPUT_PROBLEM_LENGTH = 2_000;

/** What is wrong with a tool's input, and where, without the input itself. */
export function describeInputProblem({ issues }: z.core.$ZodError): string {
  return issues
    .map(({ path, message }) => (path.length > 0 ? `${path.join(".")}: ${message}` : message))
    .join("\n")
    .slice(0, MAX_INPUT_PROBLEM_LENGTH);
}

/**
 * Why a tool call from the model could not run. The chat shows it, and the model reads it to try
 * again. Null for any other error.
 */
export function describeToolCallProblem(error: unknown): string | null {
  if (NoSuchToolError.isInstance(error)) return `${error.toolName} can’t be used right now.`;
  if (!InvalidToolInputError.isInstance(error)) return null;
  const { cause } = error;
  return TypeValidationError.isInstance(cause) && cause.cause instanceof z.core.$ZodError
    ? describeInputProblem(cause.cause)
    : "The request was cut off or garbled.";
}
