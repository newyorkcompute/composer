import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

import { unusedVars } from "../../eslint.shared.mjs";

export default defineConfig([
  {
    files: ["**/*.ts"],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    rules: { "no-undef": "off", "@typescript-eslint/no-unused-vars": unusedVars },
  },
]);
