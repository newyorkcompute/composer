import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Without this it takes `text-caption` for a color, and drops it before a real one.
const twMerge = extendTailwindMerge({ extend: { theme: { text: ["caption"] } } });

/** Joins Tailwind classes. Where two set the same thing, the later one wins. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** `cn` for the parts of ui-sdk, whose `className` can depend on their state. */
export function mergePartClassName<State>(
  base: string,
  className?: string | ((state: State) => string | undefined),
): string | ((state: State) => string) {
  if (typeof className === "function") {
    return (state) => cn(base, className(state));
  }
  return cn(base, className);
}
