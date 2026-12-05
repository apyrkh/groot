// JSON structure: keys by depth, objects in arrays as `[i]`. For `at` and `grep` every key is
// a place of its own, named by its whole path (`compilerOptions.paths["@/*"]`).
import type { Node } from "web-tree-sitter";
import type { StructureNode } from "../types";
import { place, treeSitterProvider } from "./tree-sitter";

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/** The key as written, without quotes. */
const keyText = (pair: Node): string => {
  const key = pair.childForFieldName("key");
  if (!key) return "";
  return key.namedChildren.find((x) => x.type === "string_content")?.text ?? "";
};

/** One step of a key path, in JavaScript syntax. */
const step = (path: string, key: string) =>
  IDENTIFIER.test(key) ? (path === "" ? key : `${path}.${key}`) : `${path}["${key}"]`;

/** The keys of an object (also those a parse error swallowed). */
function walkObject(object: Node, path: string, places: StructureNode[]): StructureNode[] {
  const out: StructureNode[] = [];
  for (const c of object.namedChildren) {
    if (c.type === "ERROR") out.push(...walkObject(c, path, places));
    if (c.type !== "pair") continue;
    const key = keyText(c);
    const full = step(path, key);
    places.push(place(full, c));
    const v = c.childForFieldName("value");
    out.push(place(key === "" ? '""' : key, c, v ? walk(v, full, places) : []));
  }
  return out;
}

/**
 * Every key and object item of a value: the nested outline, and the flat places in order. An
 * item of a nested array is named by all its indexes (`[1][0]`), as its place is.
 */
function walk(value: Node, path: string, places: StructureNode[], item = ""): StructureNode[] {
  if (value.type === "object" || value.type === "ERROR") return walkObject(value, path, places);
  if (value.type !== "array") return [];
  const out: StructureNode[] = [];
  let i = 0;
  for (const c of value.namedChildren) {
    if (c.type === "comment" || c.type === "ERROR") continue;
    const full = `${path}[${i}]`;
    const name = `${item}[${i}]`;
    if (c.type === "object") {
      places.push(place(full, c));
      out.push(place(name, c, walk(c, full, places)));
    } else if (c.type === "array") out.push(...walk(c, full, places, name));
    i++;
  }
  return out;
}

export const jsonProvider = treeSitterProvider({
  id: "json",
  label: "JSON",
  extensions: [".json", ".jsonc"],
  grammar: { file: "tree-sitter-json.wasm", package: "tree-sitter-json", version: "0.24.8" },
  // A trailing comma (JSONC, tsconfig): the keys before it are kept.
  harmlessError: (error) => error.text.trim() === ",",
  walk: (root) => {
    const places: StructureNode[] = [];
    const nodes: StructureNode[] = [];
    for (const c of root.namedChildren) nodes.push(...walk(c, "", places));
    return { nodes, places };
  },
});
