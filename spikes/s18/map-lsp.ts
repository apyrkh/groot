// S18: the folder map from the language server (no new dependency). One process: groot's own
// core and TS provider, one `textDocument/documentSymbol` per file, the same request `outline`
// makes. Signatures are the declaration's own source text (from the name line to its body).
// Throwaway: spike code may hold TS details that product code keeps in the provider.
import { splitLines } from "../../src/core/position.ts";
import { createToolCore, type ToolSpec } from "../../src/core/tool-core.ts";
import type { Logger } from "../../src/logger.ts";
import { createTsProvider } from "../../src/providers/ts/index.ts";
import { detectRuntime } from "../../src/runtime/index.ts";
import type { OutlineNode } from "../../src/tools/format/outline.ts";
import { type DocumentSymbol, type SymbolInformation, toNodes } from "../../src/tools/outline.ts";
import { type FileMap, type Kind, langOf, listFiles, MAX_FILE_BYTES, type Sym } from "../s13/map.ts";

const KIND = new Map<string, Kind>(Object.entries({
  function: "fn",
  class: "class",
  interface: "iface",
  type: "type",
  enum: "enum",
  const: "const",
  var: "const",
  let: "const",
  namespace: "ns",
  module: "ns",
  method: "method",
  ["constructor"]: "method",
}) as [string, Kind][]);

const oneLine = (s: string, max = 110) => {
  const t = s.replace(/\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/.*$/gm, "").replace(/\/\*[\s\S]*$/, "").replace(/\s+/g, " ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/** Declaration text from its name line up to its body or value: at most 6 lines. */
function signature(lines: readonly string[], n: OutlineNode, kind: Kind): string {
  let text = "";
  for (let i = n.line - 1; i < Math.min(lines.length, n.line + 5); i++) {
    const l = lines[i] ?? "";
    text += `${l}\n`;
    if (kind === "class" || kind === "iface" || kind === "enum" || kind === "ns") {
      if (/\{\s*\}?\s*$/.test(l)) break;
    } else if (kind === "fn" || kind === "method") {
      if (/\{\s*$|=>|;\s*$|\{\s*\}/.test(l)) break;
    } else if (kind === "type") {
      if (/;\s*$/.test(l) || /=\s*\S[\s\S]{20,}/.test(text)) break; // enough of the value
    } else if (/=>|;\s*$/.test(l) || !/[(=,<{]\s*$/.test(l)) break;
  }
  let sig = text;
  if (kind === "class" || kind === "iface" || kind === "enum" || kind === "ns") sig = sig.replace(/\s*\{\s*\}?\s*$/, "");
  else if (kind === "fn" || kind === "method") sig = sig.replace(/\s*\{\s*\}?\s*$/, "");
  else if (kind === "const") {
    // `const x = () => …` keeps the arrow head; other values are cut at `=`.
    const arrow = /^(.*?=\s*(?:async\s*)?(?:<[^>]*>)?\([^)]*\)[^=]*=>)/s.exec(sig);
    sig = arrow ? (arrow[1] as string) : sig.replace(/\s*=[\s\S]*$/, "");
  }
  return oneLine(sig.replace(/^\s*export\s+(default\s+)?/, "").replace(/^\s*declare\s+/, ""));
}

function exportedNames(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/^export\s*\{([^}]*)\}\s*(?!from)/gm))
    for (const part of (m[1] as string).split(",")) {
      const name = part.trim().split(/\s+as\s+/)[0]?.replace(/^type\s+/, "");
      if (name) out.add(name);
    }
  return out;
}

function toFileMap(path: string, text: string, raw: readonly (DocumentSymbol | SymbolInformation)[], label: Parameters<typeof toNodes>[2]): FileMap {
  const lines = splitLines(text);
  const nodes = toNodes(raw, lines, label);
  const listed = exportedNames(text);
  const syms: Sym[] = [];
  for (const n of nodes) {
    const kind = KIND.get(n.label);
    if (!kind || kind === "method") continue;
    const line = lines[n.line - 1] ?? "";
    // Re-export and import lists: counted as re-exports, not symbols.
    if (/^\s*(export|import)\s+(type\s+)?(\*|\{)/.test(line)) continue;
    // `const { a, b } = x`: one entry per line, not one per name.
    if (syms.at(-1)?.line === n.line) continue;
    // Overloads: one entry (the first signature), as in the tree-sitter map.
    const prev = syms.at(-1);
    if (prev && prev.name === n.name && prev.kind === kind) {
      prev.overloads = (prev.overloads ?? 1) + 1;
      continue;
    }
    const exported = /^\s*export\b/.test(line) || listed.has(n.name) || (n.name === "default" && /export default/.test(line));
    const members: Sym[] =
      kind === "class"
        ? n.children
            .filter((c) => c.label === "method" || c.label === "constructor")
            .map((c) => {
              const l = lines[c.line - 1] ?? "";
              return { kind: "method" as Kind, name: c.name, line: c.line, sig: signature(lines, c, "method"), exported: !/^\s*(private|protected)\b/.test(l) && !c.name.startsWith("#"), members: [] };
            })
        : [];
    syms.push({ kind, name: n.name, line: n.line, sig: signature(lines, n, kind), exported, members });
  }
  const reexports = [...text.matchAll(/^export\s+(?:type\s+)?(?:\*|\{[^}]*\})(?:\s+as\s+\w+)?\s+from\b/gm)].length;
  return { path, lang: langOf(path) ?? "typescript", lines: lines.length, bytes: text.length, syms, reexports, parseErrors: false };
}

const silent: Logger = { error() {}, warn() {}, info() {}, debug() {} };

/** Maps the TS/JS files of `dir` (relative to `root`) through one groot core in this process. */
export async function mapFolderLsp(root: string, dir: string): Promise<{ files: FileMap[]; dispose: () => Promise<void> }> {
  const runtime = detectRuntime();
  const provider = createTsProvider({ engine: runtime.getEnv("GROOT_TS_ENGINE"), serverPath: runtime.getEnv("GROOT_TS_SERVER_PATH"), logger: silent });
  const queue = listFiles(root, dir).filter((f) => !/\.(py|java)$/.test(f));
  const out: FileMap[] = [];
  const tool: ToolSpec = {
    name: "s18_map",
    description: "spike",
    readiness: "file",
    args: [],
    async run(ctx) {
      for (const rel of queue) {
        const abs = `${root}/${rel}`;
        const text = (await ctx.readText(abs)) ?? "";
        if (text.length > MAX_FILE_BYTES) {
          out.push({ path: rel, lang: langOf(rel) ?? "typescript", lines: 0, bytes: text.length, syms: [], reexports: 0, parseErrors: false, skipped: "over 512 KB" });
          continue;
        }
        const server = await ctx.server(abs);
        const raw = await server.handle.request<(DocumentSymbol | SymbolInformation)[] | null>("textDocument/documentSymbol", { textDocument: { uri: ctx.toFileUri(server.path) } }, ctx.signal);
        out.push(toFileMap(rel, server.text, raw ?? [], server.provider.outlineLabel));
      }
      return { text: "ok" };
    },
  };
  const core = createToolCore({ runtime, logger: silent, providers: [provider], tools: [tool], version: "s18" });
  const r = await core.run("s18_map", {}, { root });
  if (r.isError) throw new Error(r.text);
  return { files: out, dispose: () => core.dispose() };
}
