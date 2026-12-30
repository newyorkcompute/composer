/** The parts of an HTML tree from Markdown that matter here. */
interface TreeNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: TreeNode[];
}

/**
 * Puts every word of a reply in an element of its own, which fades in when it is added. The
 * words before it keep their elements while more text arrives, so each fades in only once.
 */
export function fadeInWords() {
  return (tree: TreeNode) => wrapWords(tree);
}

function wrapWords(node: TreeNode): void {
  node.children = node.children?.flatMap((child) => {
    if (child.type === "text") return child.value?.split(/(\s+)/).filter(Boolean).map(toWord) ?? [];
    // Code keeps its text in one piece.
    if (child.tagName !== "code") wrapWords(child);
    return child;
  });
}

function toWord(value: string): TreeNode {
  const text = { type: "text", value };
  if (!value.trim()) return text;
  return { type: "element", tagName: "span", properties: { className: ["editor-chat-appear"] }, children: [text] };
}
