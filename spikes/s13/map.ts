// S13 (code-map-spike): a tree-sitter map of a folder inside a token budget. No language server.
// Throwaway. Runtime: web-tree-sitter (wasm) + grammar wasm files from @vscode/tree-sitter-wasm.
// Works under Bun and Node. Pure enough to be called from the CLI, the MCP wrapper and the bench.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, extname, join, relative, sep } from "node:path";
import { encode } from "gpt-tokenizer";
import { Language, type Node, Parser } from "web-tree-sitter";

const require_ = createRequire(import.meta.url);
const WASM_DIR = join(dirname(require_.resolve("@vscode/tree-sitter-wasm/package.json")), "wasm");

export type Lang = "typescript" | "tsx" | "javascript" | "python" | "java";
const EXT: Record<string, Lang> = {
  ".ts": "typescript",
  ".mts": "typescript",
  ".cts": "typescript",
  ".tsx": "tsx",
  ".js": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".jsx": "javascript",
  ".py": "python",
  ".java": "java",
};
export const langOf = (file: string): Lang | undefined => EXT[extname(file)];

export type Kind = "fn" | "class" | "iface" | "type" | "enum" | "const" | "ns" | "method";
export interface Sym {
  kind: Kind;
  name: string;
  line: number; // 1-based
  sig: string; // one line, no body
  exported: boolean;
  members: Sym[]; // methods one level down
  overloads?: number;
}
export interface FileMap {
  path: string; // relative to the root, "/" separators
  lang: Lang;
  lines: number;
  bytes: number;
  syms: Sym[];
  reexports: number; // `export ... from` lines (TS/JS)
  parseErrors: boolean;
  skipped?: string; // why the file was not parsed
}

// ---- parser ----

let ready: Promise<void> | null = null;
const langs = new Map<Lang, Language>();
const parsers = new Map<Lang, Parser>();
export const timings = { initMs: 0, grammarMs: {} as Record<string, number> };

async function parserFor(lang: Lang): Promise<Parser> {
  if (!ready) {
    const t = performance.now();
    ready = Parser.init().then(() => {
      timings.initMs = performance.now() - t;
    });
  }
  await ready;
  let p = parsers.get(lang);
  if (!p) {
    const t = performance.now();
    const l = await Language.load(join(WASM_DIR, `tree-sitter-${lang}.wasm`));
    timings.grammarMs[lang] = performance.now() - t;
    langs.set(lang, l);
    p = new Parser();
    p.setLanguage(l);
    parsers.set(lang, p);
  }
  return p;
}

// ---- files ----

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "out", "target", "__pycache__"]);
export const MAX_FILE_BYTES = 512 * 1024;

/** Source files under `dir` (relative to `root`): git's tracked + untracked-not-ignored list when
 *  the root is a git repo, else a walk that skips the usual output folders. */
export function listFiles(root: string, dir: string): string[] {
  const abs = join(root, dir);
  let files: string[];
  if (existsSync(join(root, ".git"))) {
    const out = execFileSync(
      "git",
      ["-C", root, "ls-files", "-co", "--exclude-standard", "--", dir || "."],
      { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
    );
    files = out.split("\n").filter(Boolean);
  } else {
    files = [];
    const walk = (d: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        if (e.name.startsWith(".") || SKIP_DIRS.has(e.name)) continue;
        const p = join(d, e.name);
        if (e.isDirectory()) walk(p);
        else files.push(relative(root, p).split(sep).join("/"));
      }
    };
    walk(abs);
  }
  return files.filter((f) => langOf(f) && existsSync(join(root, f))).sort();
}

// ---- symbols ----

const oneLine = (s: string, max = 110) => {
  const t = s
    .replace(/\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/.*$|(?<=^|\s)#(?![!\w]).*$/gm, "")
    .replace(/\s+/g, " ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};
/** The node's text up to its body (or the whole text when it has no body). */
function head(n: Node, bodyField = "body"): string {
  const body = n.childForFieldName(bodyField);
  const text = n.text;
  return body ? text.slice(0, body.startIndex - n.startIndex) : text;
}
const nameOf = (n: Node) => n.childForFieldName("name")?.text ?? "";
const sym = (
  kind: Kind,
  name: string,
  n: Node,
  sig: string,
  exported: boolean,
  members: Sym[] = [],
): Sym => ({ kind, name, line: n.startPosition.row + 1, sig: oneLine(sig), exported, members });

// TypeScript / JavaScript

function tsMembers(body: Node | null): Sym[] {
  if (!body) return [];
  const out: Sym[] = [];
  for (const m of body.namedChildren) {
    if (!m) continue;
    if (m.type === "method_definition" || m.type === "abstract_method_signature") {
      const isPrivate = /^(?:private\b|#)/.test(m.text) || m.text.includes(" #");
      out.push(sym("method", nameOf(m), m, head(m), !isPrivate));
    } else if (m.type === "method_signature") {
      out.push(sym("method", nameOf(m), m, m.text.replace(/;$/, ""), true));
    }
  }
  return out;
}

function tsDecl(n: Node, exported: boolean, out: Sym[]): void {
  switch (n.type) {
    case "function_declaration":
    case "generator_function_declaration":
    case "function_signature":
      out.push(sym("fn", nameOf(n), n, head(n).replace(/;$/, ""), exported));
      return;
    case "class_declaration":
    case "abstract_class_declaration":
    case "class":
      out.push(sym("class", nameOf(n), n, head(n), exported, tsMembers(n.childForFieldName("body"))));
      return;
    case "interface_declaration":
      out.push(sym("iface", nameOf(n), n, head(n), exported));
      return;
    case "type_alias_declaration":
      out.push(sym("type", nameOf(n), n, n.text.replace(/;$/, ""), exported));
      return;
    case "enum_declaration":
      out.push(sym("enum", nameOf(n), n, head(n), exported));
      return;
    case "internal_module":
    case "module":
      out.push(sym("ns", nameOf(n), n, head(n), exported));
      return;
    case "ambient_declaration": {
      for (const c of n.namedChildren) if (c) tsDecl(c, exported, out);
      return;
    }
    case "lexical_declaration":
    case "variable_declaration": {
      const kw = n.text.split(/\s/, 1)[0];
      for (const d of n.namedChildren) {
        if (!d || d.type !== "variable_declarator") continue;
        const name = d.childForFieldName("name");
        if (!name || name.type !== "identifier") continue;
        const value = d.childForFieldName("value");
        const type = d.childForFieldName("type");
        if (value && /^(?:arrow_function|function_expression|function)$/.test(value.type)) {
          const arrow = head(value).replace(/=>\s*$/, "").trim();
          out.push(sym("fn", name.text, n, `${kw} ${name.text} = ${arrow}`, exported));
        } else if (value?.type === "class") {
          out.push(sym("class", name.text, n, `${kw} ${name.text} = ${head(value)}`, exported, tsMembers(value.childForFieldName("body"))));
        } else {
          const t = type ? type.text : value ? `= ${oneLine(value.text, 40)}` : "";
          out.push(sym("const", name.text, n, `${kw} ${name.text}${type ? "" : " "}${t}`, exported));
        }
      }
      return;
    }
  }
}

function tsSyms(root: Node): { syms: Sym[]; reexports: number } {
  const syms: Sym[] = [];
  const exportedNames = new Set<string>();
  let reexports = 0;
  for (const n of root.namedChildren) {
    if (!n) continue;
    if (n.type === "export_statement") {
      const decl = n.childForFieldName("declaration");
      if (decl) tsDecl(decl, true, syms);
      else if (n.childForFieldName("source")) reexports++;
      else {
        // `export { a, b as c }` and `export default a`: mark the local declarations exported.
        for (const c of n.namedChildren) {
          if (c?.type !== "export_clause") continue;
          for (const sp of c.namedChildren) {
            const nm = sp?.childForFieldName("name")?.text;
            if (nm) exportedNames.add(nm);
          }
        }
        const v = n.childForFieldName("value");
        if (v?.type === "identifier") exportedNames.add(v.text);
        if (v && /^(?:arrow_function|function_expression|class)$/.test(v.type)) {
          syms.push(sym(v.type === "class" ? "class" : "fn", "default", n, `export default ${head(v)}`, true));
        }
      }
    } else tsDecl(n, false, syms);
  }
  for (const s of syms) if (exportedNames.has(s.name)) s.exported = true;
  // Overloads: keep the first signature once, with a count.
  const out: Sym[] = [];
  for (const s of syms) {
    const prev = out[out.length - 1];
    if (prev && prev.kind === "fn" && s.kind === "fn" && prev.name === s.name) {
      prev.overloads = (prev.overloads ?? 0) + 1;
      continue;
    }
    out.push(s);
  }
  for (const s of out) if (s.overloads) s.sig += ` (+${s.overloads} overloads)`;
  return { syms: out, reexports };
}

// Python

function pyDef(n: Node, inClass: boolean): Sym | null {
  let d = n;
  if (n.type === "decorated_definition") {
    const def = n.childForFieldName("definition");
    if (!def) return null;
    d = def;
  }
  const name = nameOf(d);
  const exported = !name.startsWith("_") || (name.startsWith("__") && name.endsWith("__"));
  if (d.type === "function_definition") {
    const sig = head(d).replace(/:\s*$/, "");
    return { ...sym(inClass ? "method" : "fn", name, d, sig, exported) };
  }
  if (d.type === "class_definition") {
    const members: Sym[] = [];
    for (const c of d.childForFieldName("body")?.namedChildren ?? []) {
      if (!c) continue;
      if (c.type === "function_definition" || c.type === "decorated_definition") {
        const m = pyDef(c, true);
        if (m?.kind === "method") members.push(m);
      }
    }
    return sym("class", name, d, head(d).replace(/:\s*$/, ""), exported, members);
  }
  return null;
}

function pySyms(root: Node): Sym[] {
  const out: Sym[] = [];
  for (const n of root.namedChildren) {
    if (!n) continue;
    if (/^(?:function_definition|class_definition|decorated_definition)$/.test(n.type)) {
      const s = pyDef(n, false);
      if (s) out.push(s);
    } else if (n.type === "expression_statement") {
      const a = n.namedChildren[0];
      if (a?.type !== "assignment") continue;
      const left = a.childForFieldName("left");
      if (left?.type !== "identifier") continue;
      const t = a.childForFieldName("type");
      const right = a.childForFieldName("right");
      const sig = `${left.text}${t ? `: ${t.text}` : ""}${right ? ` = ${oneLine(right.text, 40)}` : ""}`;
      out.push(sym("const", left.text, n, sig, !left.text.startsWith("_")));
    }
  }
  return out;
}

// Java

const JAVA_TYPES: Record<string, Kind> = {
  class_declaration: "class",
  interface_declaration: "iface",
  enum_declaration: "enum",
  record_declaration: "class",
  annotation_type_declaration: "iface",
};
const javaSig = (n: Node) =>
  head(n)
    .replace(/@\w+(?:\([^)]*\))?\s*/g, "")
    .replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
const isPublic = (n: Node) => {
  const mods = n.namedChildren.find((c) => c?.type === "modifiers");
  return !!mods && /\bpublic\b/.test(mods.text);
};

function javaType(n: Node, outerIface: boolean): Sym {
  const members: Sym[] = [];
  const iface = n.type === "interface_declaration";
  for (const m of n.childForFieldName("body")?.namedChildren ?? []) {
    if (!m) continue;
    if (m.type === "method_declaration" || m.type === "constructor_declaration") {
      members.push(sym("method", nameOf(m), m, javaSig(m).replace(/;\s*$/, ""), iface || isPublic(m)));
    } else if (JAVA_TYPES[m.type]) {
      const inner = javaType(m, iface);
      members.push({ ...inner, sig: inner.sig, members: [] });
    }
  }
  return sym(JAVA_TYPES[n.type] ?? "class", nameOf(n), n, javaSig(n), outerIface || isPublic(n), members);
}

function javaSyms(root: Node): Sym[] {
  return root.namedChildren.filter((n): n is Node => !!n && !!JAVA_TYPES[n.type]).map((n) => javaType(n, false));
}

// ---- one file ----

export async function mapFile(root: string, path: string): Promise<FileMap> {
  const lang = langOf(path) as Lang;
  const abs = join(root, path);
  const bytes = statSync(abs).size;
  const base: FileMap = { path, lang, lines: 0, bytes, syms: [], reexports: 0, parseErrors: false };
  if (bytes > MAX_FILE_BYTES) return { ...base, skipped: `over ${MAX_FILE_BYTES / 1024} KB` };
  const text = readFileSync(abs, "utf8");
  base.lines = text.split("\n").length;
  if (/\.min\.js$/.test(path) || (lang === "javascript" && base.lines < 5 && bytes > 20_000)) {
    return { ...base, skipped: "minified" };
  }
  const parser = await parserFor(lang);
  const tree = parser.parse(text);
  if (!tree) return { ...base, skipped: "parse failed" };
  const root_ = tree.rootNode;
  base.parseErrors = root_.hasError;
  if (lang === "python") base.syms = pySyms(root_);
  else if (lang === "java") base.syms = javaSyms(root_);
  else Object.assign(base, tsSyms(root_));
  tree.delete();
  return base;
}

export async function mapFolder(root: string, dir: string): Promise<FileMap[]> {
  const out: FileMap[] = [];
  for (const f of listFiles(root, dir)) out.push(await mapFile(root, f));
  return out;
}

// ---- render inside a budget ----

/** Degrade order. Test files are always one count per folder. */
export const LEVELS = [
  "full",
  "method names only",
  "no method lists",
  "names only, one line per file",
  "exported names only",
  "folder counts only",
] as const;

export const tokens = (s: string) => encode(s).length;

export const isTest = (p: string) =>
  /(?:^|\/)(?:tests?|__tests__|__mocks__|__snapshots__|spec|fixtures?)\/|\.(?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)test_[^/]*\.py$|_test\.py$|Tests?\.java$|(?:^|\/)conftest\.py$/.test(
    p,
  );

function counts(files: FileMap[]) {
  let syms = 0;
  let exported = 0;
  let methods = 0;
  for (const f of files)
    for (const s of f.syms) {
      syms++;
      if (s.exported) exported++;
      methods += s.members.length;
    }
  return { syms, exported, methods };
}

const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/") + 1) : "./");

function renderLevel(all: FileMap[], level: number, title: string): string {
  const byDir = new Map<string, { src: FileMap[]; tests: number }>();
  const tests: string[] = [];
  for (const f of all) {
    if (isTest(f.path)) {
      tests.push(f.path);
      continue;
    }
    const d = dirOf(f.path);
    let e = byDir.get(d);
    if (!e) byDir.set(d, (e = { src: [], tests: 0 }));
    e.src.push(f);
  }
  // A test or fixture file counts in the closest folder above it that has source files.
  let orphanTests = 0;
  for (const t of tests) {
    let d = dirOf(t);
    while (!byDir.has(d) && d !== "./") d = dirOf(d.slice(0, -1));
    const e = byDir.get(d);
    if (e) e.tests++;
    else orphanTests++;
  }
  const dirs = [...byDir.keys()].sort();
  const src = all.filter((f) => !isTest(f.path));
  const c = counts(src);
  const lines: string[] = [
    `${title}: ${src.length} source files (${all.length - src.length} test and fixture files not listed), ${c.syms} top-level symbols (${c.exported} exported), ${c.methods} methods`,
  ];
  const testNote = (n: number) => (n ? ` + ${n} test/fixture files` : "");
  for (const d of dirs) {
    const e = byDir.get(d) as { src: FileMap[]; tests: number };
    if (level === 5) {
      const k = counts(e.src);
      lines.push(`${d} ${e.src.length} files, ${k.syms} symbols, ${k.methods} methods${testNote(e.tests)}`);
      continue;
    }
    lines.push(`${d}${testNote(e.tests)}`);
    for (const f of e.src) {
      const name = f.path.slice(d === "./" ? 0 : d.length);
      const extra = [
        f.skipped ? `skipped: ${f.skipped}` : "",
        f.reexports ? `${f.reexports} re-exports` : "",
        f.parseErrors ? "parse errors" : "",
      ].filter(Boolean);
      const label = `  ${name}${extra.length ? ` (${extra.join(", ")})` : ""}`;
      if (level >= 3) {
        const syms = level === 4 ? f.syms.filter((s) => s.exported) : f.syms;
        const hidden = f.syms.length - syms.length;
        const names = syms.map((s) => s.name + (level === 3 && !s.exported ? "*" : ""));
        lines.push(`${label}${names.length ? `: ${names.join(", ")}` : ""}${hidden ? ` (+${hidden} local)` : ""}`);
        continue;
      }
      lines.push(label);
      for (const s of f.syms) {
        const n = s.members.length;
        const pub = s.members.filter((m) => m.exported).map((m) => m.name);
        const tail =
          level === 1 && n
            ? ` [methods: ${pub.join(", ")}${n > pub.length ? ` +${n - pub.length} private` : ""}]`
            : level === 2 && n
              ? ` [${n} methods]`
              : "";
        lines.push(`    ${s.line} ${s.sig}${s.exported ? "" : " (local)"}${tail}`);
        if (level === 0)
          for (const m of s.members) lines.push(`      ${m.line} ${m.sig}${m.exported ? "" : " (private)"}`);
      }
    }
  }
  if (orphanTests) lines.push(`+ ${orphanTests} test/fixture files outside source folders`);
  if (level === 3) lines.push("(* = not exported)");
  return lines.join("\n");
}

export interface Rendered {
  text: string;
  level: number;
  tokens: number;
  fullTokens: number;
}

/** The richest level that fits `budget` tokens; the last level is cut by folders if needed. */
export function render(files: FileMap[], budget: number, title: string): Rendered {
  const c = counts(files.filter((f) => !isTest(f.path)));
  let fullTokens = 0;
  for (let level = 0; level < LEVELS.length; level++) {
    const body = renderLevel(files, level, title);
    const t = tokens(body);
    if (level === 0) fullTokens = t;
    if (t <= budget || level === LEVELS.length - 1) {
      const left: string[] = [];
      if (level === 1) left.push(`${c.methods} method signatures`);
      if (level >= 2) left.push(`${c.methods} methods`);
      if (level >= 3) left.push(`${c.syms} signatures and line numbers`);
      if (level >= 4) left.push(`${c.syms - c.exported} local symbols`);
      if (level >= 5) left.push(`${c.exported} exported symbol names`);
      let text = body;
      if (t > budget) {
        // Even folder counts do not fit: keep the first lines and say how many folders were cut.
        const ls = body.split("\n");
        let keep = ls.length;
        while (keep > 1 && tokens(ls.slice(0, keep).join("\n")) > budget - 20) keep--;
        text = `${ls.slice(0, keep).join("\n")}\n… ${ls.length - keep} more folders`;
      }
      const note =
        level === 0
          ? `level: full (${t} tokens, budget ${budget})`
          : `level: ${LEVELS[level]} (full map is ${fullTokens} tokens, budget ${budget}); left out: ${left.join(", ")}. Map a subfolder for more detail.`;
      text = `${text}\n${note}`;
      return { text, level, tokens: tokens(text), fullTokens };
    }
  }
  throw new Error("unreachable");
}
