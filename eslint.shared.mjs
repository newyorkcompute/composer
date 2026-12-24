// In 6/8 that field is 6, while a bar is 3 of the quarter notes positions are stored in.
export const barLengthFromField = [
  "MemberExpression[property.name=beatsPerBar][object.property.name=timeSignature]",
  "MemberExpression[property.name=beatsPerBar][object.name=timeSignature]",
  "VariableDeclarator[init.property.name=timeSignature] > ObjectPattern > Property[key.name=beatsPerBar]",
].map((selector) => ({ selector, message: "Use barBeats(timeSignature) for the length of a bar." }));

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
