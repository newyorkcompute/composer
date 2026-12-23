import css from "@eslint/css";
import js from "@eslint/js";
import { plugin as shadcn } from "@shadcn/lint";
import { defineConfig, globalIgnores } from "eslint/config";
import { tailwind4 } from "tailwind-csstree";
import tseslint from "typescript-eslint";

export default defineConfig([
  {
    files: ["**/*.{js,mjs,ts,tsx}"],
    extends: [js.configs.recommended, tseslint.configs.recommended],
  },
  globalIgnores(["**/.vite/**", "**/out/**"]),
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: { shadcn },
    rules: {
      "no-undef": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "shadcn/no-restyle": ["error", { allow: ["layout"] }],
      "shadcn/no-raw-colors": "error",
      "shadcn/no-arbitrary-values": ["error", { allow: ["layout"] }],
      "shadcn/no-inline-styles": "error",
      "shadcn/require-static-classes": "error",
      "shadcn/no-unknown-classes": "error",
    },
  },
  {
    // Design-system components own their appearance. The official setup
    // leaves token and inline-style checks on inside this directory.
    files: ["**/components/ui/**"],
    rules: {
      "shadcn/no-restyle": "off",
      "shadcn/no-arbitrary-values": "off",
      "shadcn/require-static-classes": "off",
    },
  },
  {
    // Hand-made controls miss the shared look and keyboard behavior. For one
    // that is drawn or dragged, disable the rule on that line and say why.
    files: ["**/*.tsx"],
    ignores: ["**/components/ui/**", "**/*.test.tsx"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "JSXOpeningElement[name.name=/^(button|input|select|textarea)$/]",
          message: "Use a component from @/components/ui instead.",
        },
      ],
    },
  },
  {
    // Colors live in custom properties. Black and white are fine for shadows.
    files: ["**/*.css"],
    plugins: { css },
    language: "css/css",
    languageOptions: { customSyntax: tailwind4 },
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "Declaration[property!=/^--/] Hash",
          message: "Use a color token instead of a hex color.",
        },
        {
          selector:
            "Declaration[property!=/^--/] Function[name=/^(rgba?|hsla?|hwb|lab|lch|oklab|oklch)$/] > Number:first-child[value!=/^(0|255)$/]",
          message: "Use a color token instead of a raw color.",
        },
      ],
    },
  },
]);
