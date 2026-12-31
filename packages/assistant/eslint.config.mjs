import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

import { handledPromises, unusedVars } from "../../eslint.shared.mjs";

export default defineConfig([
  {
    files: ["**/*.ts"],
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
              group: ["@/*", "@composer/desktop", "@composer/desktop/*", "../*"],
              message: "The assistant package can't use code from the app.",
            },
          ],
        },
      ],
    },
  },
  handledPromises(import.meta.dirname),
]);
