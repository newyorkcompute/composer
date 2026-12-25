import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

import { colorTokens, rawColor, unusedVars } from "../../eslint.shared.mjs";

export default defineConfig([
  globalIgnores(["**/coverage/**"]),
  {
    files: ["**/*.{ts,tsx}"],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    plugins: { "react-hooks": reactHooks },
    rules: {
      "no-undef": "off",
      "@typescript-eslint/no-unused-vars": unusedVars,
      "no-restricted-syntax": ["error", rawColor("Use a color token from theme.css instead.")],
      "react-hooks/set-state-in-effect": "error",
      // The app builds on this package, never the other way around.
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/*", "@composer/*", "../*"],
              message: "The interface package can't use code from the app or the song format.",
            },
          ],
        },
      ],
    },
  },
  colorTokens,
]);
