export type ClipAccessibilitySemantics = {
  role: "button" | "group";
  tabIndex: 0 | undefined;
  ariaPressed: boolean | undefined;
  ariaLabel: string;
};

export function clipAccessibilitySemantics(options: {
  clipName: string;
  trackName: string;
  selected: boolean;
  locked: boolean;
  preview: boolean;
  hasNestedControls: boolean;
}): ClipAccessibilitySemantics {
  const {
    clipName,
    trackName,
    selected,
    locked,
    preview,
    hasNestedControls,
  } = options;
  const state = selected ? "selected" : "not selected";
  const readOnlyState =
    locked || preview
      ? `, read only${locked ? ", locked" : ""}${preview ? ", preview" : ""}`
      : "";

  return {
    role: hasNestedControls ? "group" : "button",
    tabIndex: hasNestedControls ? undefined : 0,
    ariaPressed: hasNestedControls ? undefined : selected,
    ariaLabel: `${clipName} on ${trackName}, ${state}${readOnlyState}`,
  };
}
