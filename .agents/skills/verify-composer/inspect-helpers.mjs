/** Functions for the page itself, which find its controls by role and name. */
export const INSPECT_HELPERS = `
function verifyRole(el) {
  const explicit = el.getAttribute("role");
  if (explicit) return explicit;
  const tag = el.tagName;
  if (tag === "BUTTON") return "button";
  if (tag === "A" && el.hasAttribute("href")) return "link";
  if (tag === "TEXTAREA") return "textbox";
  if (tag === "SELECT") return "combobox";
  if (tag === "OPTION") return "option";
  if (tag === "INPUT") {
    const type = (el.getAttribute("type") || "text").toLowerCase();
    if (type === "checkbox") return "checkbox";
    if (type === "radio") return "radio";
    if (type === "range") return "slider";
    if (type === "number") return "spinbutton";
    if (type === "button" || type === "submit" || type === "reset") return "button";
    return "textbox";
  }
  return "";
}
function verifyName(el) {
  const aria = el.getAttribute("aria-label");
  if (aria && aria.trim()) return aria.trim().replace(/\\s+/g, " ");
  return (el.innerText || el.textContent || "").trim().replace(/\\s+/g, " ");
}
function verifyFirstLine(el) {
  return (el.innerText || "")
    .split(/\\n/)
    .map((line) => line.trim())
    .filter(Boolean)[0] || "";
}
function verifyControls() {
  const selector = "button, a[href], input, textarea, select, option, [role]";
  return [...document.querySelectorAll(selector)].map((el) => ({
    el,
    role: verifyRole(el),
    name: verifyName(el),
    firstLine: verifyFirstLine(el),
    pressed: el.getAttribute("aria-pressed"),
    disabled: el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true",
  })).filter((item) => item.role && (item.name || item.firstLine));
}
function verifyMatches(role, name) {
  return verifyControls().filter((item) => {
    if (item.role !== role) return false;
    if (!name) return true;
    return item.name === name || item.firstLine === name;
  });
}
`;
