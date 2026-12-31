import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

import { handledPromises, unusedVars } from "../../eslint.shared.mjs";

export default defineConfig([
  {
    files: ["**/*.{ts,mjs}"],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    rules: {
      "no-undef": "off",
      "@typescript-eslint/no-unused-vars": unusedVars,
      // The app builds on this package, never the other way around.
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/*", "@composer/*"],
              message: "The effects package can't use code from the app or the song.",
            },
          ],
        },
      ],
    },
  },
  handledPromises(import.meta.dirname),
]);
