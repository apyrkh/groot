// HTML structure: landmark elements and elements with an id, as `tag#id.class…`.
import type { Node } from "web-tree-sitter";
import type { StructureNode } from "../types";
import { place, treeSitterProvider } from "./tree-sitter";

/** Elements listed with or without an id: the map of a page. */
const LANDMARKS = new Set([
  "header",
  "nav",
  "main",
  "section",
  "article",
  "aside",
  "footer",
  "form",
  "dialog",
  "template",
  "script",
  "style",
]);
const ELEMENTS = new Set(["element", "script_element", "style_element"]);
/** Classes shown in a name; Tailwind elements carry many, the first few tell which one it is. */
const MAX_CLASSES = 3;

function attributeValue(attr: Node): string | undefined {
  const v = attr.namedChildren.find(
    (x) => x.type === "attribute_value" || x.type === "quoted_attribute_value",
  );
  if (!v) return undefined;
  if (v.type === "attribute_value") return v.text;
  return v.namedChildren.find((x) => x.type === "attribute_value")?.text ?? "";
}

/** `tag#id.c1.c2.c3…` of an element to list, or undefined for one that is not listed. */
function elementName(el: Node): string | undefined {
  const tag = el.namedChildren.find((x) => x.type === "start_tag" || x.type === "self_closing_tag");
  const tagName = tag?.namedChildren.find((x) => x.type === "tag_name")?.text.toLowerCase();
  if (!tag || !tagName) return undefined;
  let id: string | undefined;
  let classes: string[] = [];
  for (const attr of tag.namedChildren) {
    if (attr.type !== "attribute") continue;
    const name = attr.namedChildren.find((x) => x.type === "attribute_name")?.text.toLowerCase();
    const value = attributeValue(attr)?.trim();
    if (name === "id" && value) id = value;
    else if (name === "class" && value) classes = value.split(/\s+/);
  }
  if (id === undefined && !LANDMARKS.has(tagName)) return undefined;
  const shown = classes.slice(0, MAX_CLASSES).map((c) => `.${c}`);
  const more = classes.length > MAX_CLASSES ? "…" : "";
  return `${tagName}${id === undefined ? "" : `#${id}`}${shown.join("")}${more}`;
}

function walk(container: Node): StructureNode[] {
  const out: StructureNode[] = [];
  for (const c of container.namedChildren) {
    if (ELEMENTS.has(c.type)) {
      const kids = walk(c);
      const name = elementName(c);
      // An element that is not listed passes its listed elements to the one around it.
      if (name) out.push(place(name, c, kids));
      else out.push(...kids);
    } else if (c.type === "ERROR") out.push(...walk(c));
  }
  return out;
}

export const htmlProvider = treeSitterProvider({
  id: "html",
  label: "HTML",
  extensions: [".html", ".htm"],
  grammar: { file: "tree-sitter-html.wasm", package: "tree-sitter-html", version: "0.23.2" },
  walk: (root) => ({ nodes: walk(root) }),
});
