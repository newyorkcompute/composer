import css from "@eslint/css";
import js from "@eslint/js";
import { plugin as shadcn } from "@shadcn/lint";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";
import { tailwind4 } from "tailwind-csstree";
import tseslint from "typescript-eslint";

// In 6/8 that field is 6, while a bar is 3 of the quarter notes positions are stored in.
const barLengthFromField = [
  "MemberExpression[property.name=beatsPerBar][object.property.name=timeSignature]",
  "MemberExpression[property.name=beatsPerBar][object.name=timeSignature]",
  "VariableDeclarator[init.property.name=timeSignature] > ObjectPattern > Property[key.name=beatsPerBar]",
].map((selector) => ({ selector, message: "Use barBeats(timeSignature) for the length of a bar." }));

export default defineConfig([
  {
    files: ["**/*.{js,mjs,ts,tsx}"],
    extends: [js.configs.recommended, tseslint.configs.recommended],
  },
  {
    // These files run partly in Node and partly in the page they open.
    files: ["**/scripts/{composer-app,song-tests,ui-audit}/*.mjs"],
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
          message: "Use a component from @/components/ui instead.",
        },
        ...barLengthFromField,
      ],
    },
  },
  {
    // Canvas code reads its colors from the tokens in globals.css.
    files: ["src/renderer/**/*.ts", "**/src/renderer/**/*.ts"],
    ignores: ["**/*.test.ts", "**/lib/ui/palette.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "Literal[value=/^(#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|(rgb|hsl)a?[(](?!0 0 0|255 255 255).*)$/i]",
          message: "Read a color token from globals.css instead.",
        },
        ...barLengthFromField,
      ],
    },
  },
  {
    // Colors live in custom properties, in OKLCH. Black and white are fine for shadows.
    files: ["**/*.css"],
    plugins: { css },
    language: "css/css",
    languageOptions: { customSyntax: tailwind4 },
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          // The parser leaves the value of a custom property as raw text.
          selector:
            "Declaration[property=/^--/] > Raw[value=/#[0-9a-f]{3,8}\\b|\\b(rgb|hsl)a?[(](?!0 0 0|255 255 255)|\\b(hwb|lab|lch|oklab)[(]/i]",
          message: "Write color tokens in oklch().",
        },
        {
          selector: "Hash",
          message: "Use a color token instead of a hex color.",
        },
        {
          selector:
            "Function[name=/^(rgba?|hsla?|hwb|lab|lch|oklab)$/] > Number:first-child[value!=/^(0|255)$/]",
          message: "Use a color token instead of a raw color.",
        },
        {
          selector: "Declaration[property!=/^--/] Function[name=oklch] > Number:first-child",
          message: "Use a color token instead of a raw color.",
        },
        {
          selector:
            "Declaration[property!=/^--/] Function[name=var] > Identifier[name=/^--(neutral|green|yellow|amber|red|pink)-[0-9]+$/]",
          message: "Use a token named for its role. Ramp steps only feed those tokens.",
        },
      ],
    },
  },
]);
