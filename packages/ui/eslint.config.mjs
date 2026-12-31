import js from "@eslint/js";
import { plugin as shadcn } from "@shadcn/lint";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

import { colorTokens, handledPromises, interfaceMistakes, rawColor, unusedVars } from "../../eslint.shared.mjs";

export default defineConfig([
  globalIgnores(["**/coverage/**"]),
  {
    files: ["**/*.{ts,tsx}"],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    plugins: { "react-hooks": reactHooks },
    rules: {
      "no-undef": "off",
      "@typescript-eslint/no-unused-vars": unusedVars,
      "no-restricted-syntax": [
        "error",
        rawColor("Use a color token from theme.css instead."),
        ...interfaceMistakes,
      ],
      "react-hooks/set-state-in-effect": "error",
      // The app builds on this package, never the other way around.
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/*", "@composer/*", "!@composer/ui", "../../*"],
              message: "The interface package can't use code from the app or the song format.",
            },
          ],
        },
      ],
    },
  },
  {
    // Controls styled with Tailwind. They own their look, so the rules against
    // restyling one, which the app has, are left out.
    files: ["**/components/**/*.tsx"],
    plugins: { shadcn },
    rules: {
      "shadcn/no-raw-colors": "error",
      "shadcn/no-inline-styles": "error",
      "shadcn/no-unknown-classes": "error",
    },
  },
  handledPromises(import.meta.dirname),
  colorTokens,
]);
