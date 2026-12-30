import js from "@eslint/js";
import { plugin as shadcn } from "@shadcn/lint";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

import { barLengthFromField, colorTokens, interfaceMistakes, rawColor, unusedVars } from "../../eslint.shared.mjs";

const importsMain = {
  regex: "^((\\.\\./)+|@composer/desktop/)main(/|$)",
  message:
    "The window can't use code from Electron's main process. Move what both need to src/shared, or call it through window.composer.",
};
const importsRenderer = {
  regex: "^(@/|((\\.\\.?/)+|@composer/desktop/)renderer(/|$))",
  message:
    "Only the window can use code from src/renderer. Move what both need to src/shared.",
};

export default defineConfig([
  {
    files: ["**/*.{js,mjs,ts,tsx}"],
    extends: [js.configs.recommended, tseslint.configs.recommended],
  },
  {
    // These files run partly in Node and partly in the page they open.
    files: ["**/scripts/{composer-app,random-test,song-tests,ui-audit}/*.mjs"],
    rules: { "no-undef": "off" },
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
    settings: {
      shadcn: {
        ui: ["@composer/ui/components", "@/components/ui"],
        themeImports: ["^@composer/ui/"],
      },
    },
    rules: {
      "no-undef": "off",
      "@typescript-eslint/no-unused-vars": unusedVars,
      "shadcn/no-restyle": ["error", { allow: ["layout"] }],
      "shadcn/no-raw-colors": "error",
      "shadcn/no-arbitrary-values": ["error", { allow: ["layout"] }],
      "shadcn/no-inline-styles": "error",
      "shadcn/require-static-classes": "error",
      "shadcn/no-unknown-classes": "error",
    },
  },
  {
    // A promise nobody waits for hides its error. Await it or catch it. Where
    // the error is handled elsewhere, mark it with `void`.
    files: ["**/*.{ts,tsx}"],
    ignores: ["**/*.test.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
    },
  },
  {
    // The window and Electron's main process are separate programs. Code that
    // slips from one into the other can freeze the window.
    files: ["src/renderer/**/*.{ts,tsx}", "**/src/renderer/**/*.{ts,tsx}"],
    rules: { "no-restricted-imports": ["error", { patterns: [importsMain] }] },
  },
  {
    files: ["**/src/{main,preload}.ts", "**/src/main/**/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: { "no-restricted-imports": ["error", { patterns: [importsRenderer] }] },
  },
  {
    files: ["**/src/shared/**/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: { "no-restricted-imports": ["error", { patterns: [importsMain, importsRenderer] }] },
  },
  {
    // Everything outside lib/audio makes sound through one interface, so that the
    // engine behind it can be replaced.
    files: ["src/renderer/**/*.{ts,tsx}", "**/src/renderer/**/*.{ts,tsx}"],
    ignores: ["**/lib/audio/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            importsMain,
            {
              group: [
                "tone",
                "**/audio/playback-engine",
                "**/audio/bounce-engine",
                "**/audio/live-audio-context",
              ],
              message: "Use audioEngine from @/lib/audio/audio-engine instead.",
            },
          ],
        },
      ],
    },
  },
  {
    // Copying props or state into more state renders twice and can go stale.
    // Compute the value while rendering instead. React Doctor covers the other
    // hook rules. https://react.dev/learn/you-might-not-need-an-effect
    files: ["src/renderer/**/*.{ts,tsx}", "**/src/renderer/**/*.{ts,tsx}"],
    ignores: ["**/*.test.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: { "react-hooks/set-state-in-effect": "error" },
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
          message: "Use a component from @composer/ui/components instead.",
        },
        ...interfaceMistakes,
        ...barLengthFromField,
      ],
    },
  },
  {
    // Canvas code reads its colors from CSS tokens.
    files: ["src/renderer/**/*.ts", "**/src/renderer/**/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        rawColor("Read a color token from CSS instead."),
        ...barLengthFromField,
      ],
    },
  },
  colorTokens,
]);
