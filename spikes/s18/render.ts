// S18: render a folder map inside a token budget, with a degrade PER FOLDER (the S13 lesson: one
// level for the whole map is a cliff). Input is S13's FileMap, from either source (tree-sitter or
// the language server). Tests and fixtures are only counted. The last line says what was left out.
import { type FileMap, isTest, type Sym, tokens } from "../s13/map.ts";

/** Per-folder levels, richest first. */
export const LEVELS = ["full", "method names", "no methods", "names", "exported names", "counts"] as const;

const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/") + 1) : "./");

interface Folder {
  dir: string;
  src: FileMap[];
  tests: number;
}

function group(files: FileMap[]): { folders: Folder[]; orphanTests: number } {
  const byDir = new Map<string, Folder>();
  const tests: string[] = [];
  for (const f of files) {
    if (isTest(f.path)) {
      tests.push(f.path);
      continue;
    }
    const d = dirOf(f.path);
    let e = byDir.get(d);
    if (!e) byDir.set(d, (e = { dir: d, src: [], tests: 0 }));
    e.src.push(f);
  }
  let orphanTests = 0;
  for (const t of tests) {
    let d = dirOf(t);
    while (!byDir.has(d) && d !== "./") d = dirOf(d.slice(0, -1));
    const e = byDir.get(d);
    if (e) e.tests++;
    else orphanTests++;
  }
  return { folders: [...byDir.values()].sort((a, b) => a.dir.localeCompare(b.dir)), orphanTests };
}

const count = (src: FileMap[]) => {
  let syms = 0;
  let exported = 0;
  let methods = 0;
  for (const f of src)
    for (const s of f.syms) {
      syms++;
      if (s.exported) exported++;
      methods += s.members.length;
    }
  return { syms, exported, methods };
};

function symLine(s: Sym, level: number): string[] {
  const n = s.members.length;
  const pub = s.members.filter((m) => m.exported).map((m) => m.name);
  const tail =
    level === 1 && n
      ? ` [${pub.join(", ")}${n > pub.length ? ` +${n - pub.length} private` : ""}]`
      : level === 2 && n
        ? ` [${n} methods]`
        : "";
  const out = [`    ${s.line} ${s.sig}${s.exported ? "" : " (local)"}${tail}`];
  if (level === 0) for (const m of s.members) out.push(`      ${m.line} ${m.sig}${m.exported ? "" : " (private)"}`);
  return out;
}

function renderFolder(f: Folder, level: number): string {
  const testNote = f.tests ? ` + ${f.tests} test/fixture files` : "";
  if (level === 5) {
    const k = count(f.src);
    return `${f.dir} ${f.src.length} files, ${k.syms} symbols (${k.exported} exported)${testNote}`;
  }
  const lines = [`${f.dir}${testNote}`];
  for (const file of f.src) {
    const name = file.path.slice(f.dir === "./" ? 0 : f.dir.length);
    const extra = [file.skipped ? `skipped: ${file.skipped}` : "", file.reexports ? `${file.reexports} re-exports` : ""].filter(Boolean);
    const label = `  ${name}${extra.length ? ` (${extra.join(", ")})` : ""}`;
    if (level >= 3) {
      const syms = level === 4 ? file.syms.filter((s) => s.exported) : file.syms;
      const hidden = file.syms.length - syms.length;
      const names = syms.map((s) => s.name + (level === 3 && !s.exported ? "*" : ""));
      lines.push(`${label}${names.length ? `: ${names.join(", ")}` : ""}${hidden ? ` (+${hidden} local)` : ""}`);
      continue;
    }
    lines.push(label);
    for (const s of file.syms) lines.push(...symLine(s, level));
  }
  return lines.join("\n");
}

export interface Rendered {
  text: string;
  tokens: number;
  fullTokens: number;
  /** Folders per level, e.g. [3, 0, 1, 0, 0, 2]. */
  levels: number[];
}

/**
 * Every folder starts full. While the map is over budget, the folder that costs the most tokens
 * drops one level. If every folder is at counts and it still does not fit, the last folders are cut.
 */
export function render(files: FileMap[], budget: number, title: string): Rendered {
  const { folders, orphanTests } = group(files);
  const src = files.filter((f) => !isTest(f.path));
  const c = count(src);
  const head = `${title}: ${src.length} source files (${files.length - src.length} test and fixture files not listed), ${c.syms} top-level symbols (${c.exported} exported), ${c.methods} methods`;
  const cache = new Map<string, { text: string; tok: number }>();
  const part = (f: Folder, level: number) => {
    const k = `${f.dir}\0${level}`;
    let v = cache.get(k);
    if (!v) {
      const text = renderFolder(f, level);
      v = { text, tok: tokens(text) + 1 };
      cache.set(k, v);
    }
    return v;
  };
  const level = folders.map(() => 0);
  const fixed = tokens(head) + 60; // head + the last line
  const total = () => fixed + folders.reduce((n, f, i) => n + part(f, level[i] as number).tok, 0);
  const fullTokens = total() - 60;
  for (;;) {
    if (total() <= budget) break;
    let worst = -1;
    for (let i = 0; i < folders.length; i++) {
      if ((level[i] as number) >= 5) continue;
      if (worst < 0 || part(folders[i] as Folder, level[i] as number).tok > part(folders[worst] as Folder, level[worst] as number).tok) worst = i;
    }
    if (worst < 0) break;
    (level as number[])[worst]++;
  }
  const lines = [head];
  let cut = 0;
  let used = tokens(head) + 60;
  for (let i = 0; i < folders.length; i++) {
    const p = part(folders[i] as Folder, level[i] as number);
    if (used + p.tok > budget && i > 0) {
      cut = folders.length - i;
      break;
    }
    used += p.tok;
    lines.push(p.text);
  }
  if (orphanTests) lines.push(`+ ${orphanTests} test/fixture files outside source folders`);
  const levels = LEVELS.map((_, l) => level.filter((x) => x === l).length);
  const degraded = level.filter((x) => x > 0).length;
  let note: string;
  if (degraded === 0) note = `map: full (budget ${budget})`;
  else {
    const left: string[] = [];
    const lostMethods = folders.reduce((n, f, i) => n + ((level[i] as number) >= 1 ? count(f.src).methods : 0), 0);
    const lostSigs = folders.reduce((n, f, i) => n + ((level[i] as number) >= 3 ? count(f.src).syms : 0), 0);
    if (lostMethods) left.push(`${lostMethods} method signatures`);
    if (lostSigs) left.push(`${lostSigs} symbol signatures`);
    if (cut) left.push(`${cut} folders`);
    const by = levels.map((n, l) => (n && l > 0 ? `${n} at ${LEVELS[l]}` : "")).filter(Boolean).join(", ");
    note = `map: ${folders.length - degraded} of ${folders.length} folders full, ${by} (full map ${fullTokens} tokens, budget ${budget}); left out: ${left.join(", ")}. Map a subfolder or raise --budget for more.`;
  }
  lines.push(note);
  const text = lines.join("\n");
  return { text, tokens: tokens(text), fullTokens, levels };
}
