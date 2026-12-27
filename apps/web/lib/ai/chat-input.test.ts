import { expect, it } from "vitest";

import { mostTokens } from "./chat-input";

// Counted with OpenAI's o200k_base tokenizer.
it.each([
  ["random letters", "zqxjkvbwpfgyhmcu", 9],
  ["single letters", "q x z j k v b w", 8],
  ["random base64", "9f3KzQ7xLw2vRb8TnYc5", 19],
  ["digits, which some models read one by one", "8315076294", 10],
  ["symbols", "}~^{|`$%&@#", 10],
  ["rare characters, one for each byte", "\u{2a6d6}\u{2b740}", 8],
])("counts no fewer tokens than a model finds in %s", (_what, text, real) => {
  expect(mostTokens(text)).toBeGreaterThanOrEqual(real);
});

it("stays close enough for ordinary text", () => {
  const sentence = "Make the bass line warmer and bring the drums in after eight bars.";
  expect(mostTokens(sentence)).toBeLessThan(14 * 4);
});
