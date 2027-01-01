import { defineConfig } from "vitest/config";

import desktop from "../../vitest.config.ts";

/** Apart from the other tests, because with API keys these cost money. */
export default defineConfig({
  resolve: desktop.resolve,
  test: {
    root: import.meta.dirname,
    include: ["chat-check.test.ts"],
    testTimeout: 300_000,
    // OpenAI allows a million tokens a minute, and each step sends about 26,000.
    maxConcurrency: 2,
  },
});
