import next from "@next/eslint-plugin-next";
import js from "@eslint/js";
import { plugin as shadcn } from "@shadcn/lint";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

import { colorTokens, interfaceMistakes, rawColor, rawControl, unusedVars } from "../../eslint.shared.mjs";

export default defineConfig([
  globalIgnores(["**/.next/**", "**/coverage/**", "**/next-env.d.ts"]),
  {
    files: ["**/*.{ts,tsx}"],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      next.configs["core-web-vitals"],
    ],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    settings: {
      next: { rootDir: import.meta.dirname },
      shadcn: { componentImports: ["^@composer/ui(/|$)"] },
    },
    plugins: { "react-hooks": reactHooks, shadcn },
    rules: {
      "no-undef": "off",
      "@typescript-eslint/no-unused-vars": unusedVars,
      "no-restricted-syntax": [
        "error",
        rawColor("Use a color token from theme.css instead."),
        rawControl,
        ...interfaceMistakes,
      ],
      "react-hooks/set-state-in-effect": "error",
      "shadcn/no-raw-colors": "error",
    },
  },
  {
    // A promise nobody waits for hides its error. Await it or catch it.
    files: ["**/*.{ts,tsx}"],
    ignores: ["**/*.test.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
    },
  },
  colorTokens,
]);
