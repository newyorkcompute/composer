import css from "@eslint/css";
import { tailwind4 } from "tailwind-csstree";

// In 6/8 that field is 6, while a bar is 3 of the quarter notes positions are stored in.
export const barLengthFromField = [
  "MemberExpression[property.name=beatsPerBar][object.property.name=timeSignature]",
  "MemberExpression[property.name=beatsPerBar][object.name=timeSignature]",
  "VariableDeclarator[init.property.name=timeSignature] > ObjectPattern > Property[key.name=beatsPerBar]",
].map((selector) => ({ selector, message: "Use barBeats(timeSignature) for the length of a bar." }));

/** Mistakes in JSX that look fine on screen, or only in one of the two color modes. */
export const interfaceMistakes = [
  {
    selector:
      "JSXOpeningElement:has(JSXAttribute[name.name='aria-pressed']):has(JSXAttribute[name.name=/^(aria-label|label)$/] ConditionalExpression)",
    message:
      "A screen reader would say \"Unmute, pressed\". Keep one name, and let aria-pressed say whether it is on.",
  },
  {
    selector: "JSXOpeningElement:has(JSXAttribute[name.name='aria-pressed']):has(JSXAttribute[name.name='aria-expanded'])",
    message: "Use aria-expanded for something that opens, or aria-pressed for something that is on. Not both.",
  },
  {
    selector: ":matches(Literal[value=/\\btext-destructive\\b/], TemplateElement[value.raw=/\\btext-destructive\\b/])",
    message: "Use text-danger. The solid red is too dark for small text on a dialog.",
  },
  {
    selector:
      "JSXAttribute[name.name='role'][value.value=/^(alertdialog|checkbox|combobox|dialog|grid|listbox|menu|menubar|menuitem|meter|option|progressbar|radio|radiogroup|scrollbar|searchbox|separator|slider|spinbutton|switch|tab|tablist|tabpanel|toolbar|tooltip|tree|treeitem)$/]",
    message:
      "ui-sdk has a component for this, with its keyboard and focus. Look in @composer/ui/components, then the ui-sdk skill. For a part drawn or dragged on the timeline, disable the rule on that line and say why.",
  },
];

/** Hand-made controls miss the shared look and keyboard behavior. */
export const rawControl = {
  selector:
    "JSXOpeningElement[name.name=/^(button|input|select|textarea)$/]:not(:has(JSXAttribute[name.name='type'][value.value='hidden']))",
  message: "Use a component from @composer/ui/components instead.",
};

/** For code that can't use CSS, where a color written out would miss light mode. */
export function rawColor(message) {
  return {
    selector:
      "Literal[value=/^(#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|(rgb|hsl)a?[(](?!0 0 0|255 255 255).*)$/i]",
    message,
  };
}

export const unusedVars = [
  "error",
  { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
];

/** Colors live in custom properties, in OKLCH. Black and white are fine for shadows. */
export const colorTokens = {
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
};

/**
 * A promise nobody waits for hides its error. Await it or catch it. Where the error is handled
 * elsewhere, mark it with `void`. `tsconfigRootDir` is the folder of the config that uses this.
 */
export function handledPromises(tsconfigRootDir) {
  return {
    files: ["**/*.{ts,tsx}"],
    ignores: ["**/*.test.{ts,tsx}"],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir } },
    rules: {
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
    },
  };
}
