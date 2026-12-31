export interface ShortcutEntry {
  action: string;
  /** Key names joined with +, where "mod" is Command, or Control outside macOS. */
  keys: readonly string[];
}

export interface ShortcutGroup {
  title: string;
  shortcuts: readonly ShortcutEntry[];
}

export const CHAT_SHORTCUT = "mod+I";
export const MIXER_SHORTCUT = "X";
export const SETTINGS_SHORTCUT = "mod+,";

/** Every shortcut that the app handles, for people to look up. */
export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    title: "Playback",
    shortcuts: [
      { action: "Play or stop", keys: ["Space"] },
      { action: "Go to the start", keys: ["Return"] },
      { action: "Record", keys: ["R"] },
      { action: "Cycle on or off", keys: ["C"] },
      { action: "Cycle the selected clips", keys: ["mod+L"] },
      { action: "Metronome on or off", keys: ["K"] },
      { action: "Play notes with your keyboard", keys: ["mod+K"] },
    ],
  },
  {
    title: "Clips and notes",
    shortcuts: [
      { action: "Select all", keys: ["mod+A"] },
      { action: "Cut, copy, paste", keys: ["mod+X", "mod+C", "mod+V"] },
      { action: "Duplicate", keys: ["mod+D"] },
      { action: "Delete", keys: ["Delete"] },
      { action: "Move by one grid step", keys: ["←", "→"] },
      { action: "Copy", keys: ["alt+Drag"] },
      { action: "Move without the grid", keys: ["mod+Drag"] },
      { action: "Cancel a drag", keys: ["Esc"] },
    ],
  },
  {
    title: "Clips only",
    shortcuts: [
      { action: "Move by one bar", keys: ["shift+←", "shift+→"] },
      { action: "Split at the playhead", keys: ["mod+E"] },
      { action: "Join into one clip", keys: ["mod+J"] },
    ],
  },
  {
    title: "Sections",
    shortcuts: [
      { action: "Duplicate with its music", keys: ["mod+D"] },
      { action: "Rename", keys: ["Return"] },
      { action: "Delete the label", keys: ["Delete"] },
    ],
  },
  {
    title: "Notes only",
    shortcuts: [
      { action: "Move by a semitone", keys: ["↑", "↓"] },
      { action: "Move by an octave", keys: ["shift+↑", "shift+↓"] },
    ],
  },
  {
    title: "Tracks",
    shortcuts: [
      { action: "Select the track above or below", keys: ["↑", "↓"] },
      { action: "Select more tracks", keys: ["shift+↑", "shift+↓"] },
      { action: "Mute", keys: ["M"] },
      { action: "Solo", keys: ["S"] },
      { action: "Show or hide automation", keys: ["A"] },
      { action: "Delete the selected tracks", keys: ["Delete"] },
    ],
  },
  {
    title: "View",
    shortcuts: [
      { action: "Open or hide the chat", keys: [CHAT_SHORTCUT] },
      { action: "Open or hide the mixer", keys: [MIXER_SHORTCUT] },
      { action: "Zoom in time", keys: ["mod+Scroll"] },
      { action: "Zoom track or note height", keys: ["alt+Scroll"] },
      { action: "Scroll sideways", keys: ["shift+Scroll"] },
      { action: "Make the app larger or smaller", keys: ["mod++", "mod+-"] },
    ],
  },
  {
    title: "Project",
    shortcuts: [
      { action: "Undo", keys: ["mod+Z"] },
      { action: "Redo", keys: ["mod+shift+Z"] },
      { action: "Save", keys: ["mod+S"] },
      { action: "Save as", keys: ["mod+shift+S"] },
      { action: "Open", keys: ["mod+O"] },
      { action: "New project", keys: ["mod+N"] },
      { action: "New window", keys: ["mod+shift+N"] },
      { action: "Close window", keys: ["mod+W"] },
      { action: "Settings", keys: [SETTINGS_SHORTCUT] },
      { action: "This list", keys: ["mod+/"] },
    ],
  },
];

const MAC_SYMBOLS = new Map([
  ["alt", "⌥"],
  ["shift", "⇧"],
  ["mod", "⌘"],
]);
const NAMES = new Map([
  ["mod", "Ctrl"],
  ["alt", "Alt"],
  ["shift", "Shift"],
  ["Return", "Enter"],
]);

/** What is printed on the keys: "mod+shift+Z" is ⇧⌘Z on a Mac, and Ctrl+Shift+Z elsewhere. */
export function shortcutLabel(keys: string, isMac: boolean): string {
  const [, held = "", key = keys] = /^((?:(?:mod|alt|shift)\+)*)(.+)$/.exec(keys) ?? [];
  const modifiers = new Set(held.split("+").filter(Boolean));
  if (!isMac) return [...modifiers, key].map((name) => NAMES.get(name) ?? name).join("+");
  // macOS always writes Option, Shift, Command in this order.
  const symbols = [...MAC_SYMBOLS].flatMap(([name, symbol]) =>
    modifiers.has(name) ? [symbol] : [],
  );
  return symbols.join("") + (key.length > 1 && symbols.length > 0 ? ` ${key}` : key);
}
