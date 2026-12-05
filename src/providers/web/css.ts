// CSS structure: rules, at-rules (parents of their block), custom properties. No other
// declarations, no keyframe steps.
import type { Node } from "web-tree-sitter";
import type { StructureNode } from "../types";
import { oneLine, place, treeSitterProvider } from "./tree-sitter";

/** The body of an at-rule: what it holds, listed under it. */
const BODIES = new Set(["block", "keyframe_block_list"]);

const isAtRule = (n: Node) => n.type === "at_rule" || n.type.endsWith("_statement");

/** The at-rule's text before its body (or all of it), without the final `;`. */
function atRuleName(n: Node, body: Node | undefined): string {
  const text = n.text;
  const head = body ? text.slice(0, text.length - body.text.length) : text;
  return oneLine(head.replace(/;\s*$/, ""));
}

function walk(container: Node, top: boolean): StructureNode[] {
  const out: StructureNode[] = [];
  for (const c of container.namedChildren) {
    if (c.type === "ERROR") {
      // Recovered rules inside a parse error are still rules.
      out.push(...walk(c, top));
    } else if (c.type === "rule_set") {
      const selectors = c.namedChildren.find((x) => x.type === "selectors");
      const block = c.namedChildren.find((x) => x.type === "block");
      if (selectors) out.push(place(oneLine(selectors.text), c, block ? walk(block, false) : []));
    } else if (c.type === "declaration") {
      const prop = c.namedChildren.find((x) => x.type === "property_name");
      if (prop?.text.startsWith("--")) out.push(place(prop.text, c));
    } else if (isAtRule(c)) {
      const last = c.namedChildren.at(-1);
      const body = last && BODIES.has(last.type) ? last : undefined;
      // An at-rule without a body inside a rule (`@apply`) is a declaration, not structure.
      if (!body && !top) continue;
      const kids = body?.type === "block" ? walk(body, false) : [];
      out.push(place(atRuleName(c, body), c, kids));
    }
  }
  return out;
}

export const cssProvider = treeSitterProvider({
  id: "css",
  label: "CSS",
  extensions: [".css"],
  grammar: { file: "tree-sitter-css.wasm", package: "tree-sitter-css", version: "0.25.0" },
  walk: (root) => ({ nodes: walk(root, true) }),
});
