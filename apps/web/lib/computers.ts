/** What people on the updates list can say they use. The database allows only these ids. */
export const COMPUTERS = [
  { id: "windows", name: "Windows" },
  { id: "linux", name: "Linux" },
  { id: "intel-mac", name: "Intel Mac" },
  { id: "apple-mac", name: "Mac with an Apple chip" },
] as const;

export type Computer = (typeof COMPUTERS)[number]["id"];

/** Undefined for anything else, such as a form that was opened before it asked. */
export function parseComputer(value: unknown): Computer | undefined {
  return COMPUTERS.find(({ id }) => id === value)?.id;
}
