// S7 helpers: find Java symbols with cross-module use, and text-based ground truth. Needs `rg`.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

export interface JSym {
  kind: "interface" | "method" | "class";
  name: string;
  file: string; // relative to root
  line: number; // 0-based
  col: number;
}

const rg = (root: string, args: string[]) => {
  try {
    return execFileSync("rg", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 30 }).trim();
  } catch {
    return ""; // rg exits 1 on no match
  }
};
const GLOBS = ["-g", "*.java", "-g", "!**/test/**", "-g", "!**/tests/**", "-g", "!**/target/**", "-g", "!**/build/**", "-g", "!package-info.java", "-g", "!module-info.java"];

const moduleCache = new Map<string, string>();
/** Nearest ancestor directory with a build file; "(root)" if none. */
export function moduleOf(root: string, file: string): string {
  let dir = dirname(file);
  const seen: string[] = [];
  for (;;) {
    const hit = moduleCache.get(dir);
    if (hit !== undefined) {
      for (const s of seen) moduleCache.set(s, hit);
      return hit;
    }
    seen.push(dir);
    if (["pom.xml", "build.gradle", "build.gradle.kts"].some((b) => existsSync(join(root, dir, b))) && dir !== ".") {
      for (const s of seen) moduleCache.set(s, dir);
      return dir;
    }
    if (dir === "." || dir === "/") {
      for (const s of seen) moduleCache.set(s, "(root)");
      return "(root)";
    }
    dir = dirname(dir);
  }
}

export function javaFiles(root: string): string[] {
  const out = rg(root, ["--files", ...GLOBS]);
  return out ? out.split("\n") : [];
}

/**
 * Files that use `name` as a word. `code: true` skips comment-only lines and imports (strict truth);
 * `code: false` keeps every line (loose truth: Javadoc links and strings count too).
 */
export function wordFiles(root: string, name: string, code = true): string[] {
  const out = rg(root, ["-n", "-w", "--no-heading", "-g", "*.java", "-g", "!**/target/**", "-g", "!**/build/**", "-e", name]);
  const files = new Set<string>();
  for (const l of out ? out.split("\n") : []) {
    const m = /^(.*?):(\d+):(.*)$/.exec(l);
    if (!m) continue;
    if (code && /^\s*(\*|\/\/|\/\*|import\s)/.test(m[3]!)) continue;
    files.add(m[1]!);
  }
  return [...files].sort();
}

/** Files whose type header (class, interface, enum, record) extends or implements `name`. */
function directImplementors(root: string, name: string): string[] {
  const out = rg(root, ["-U", "-l", "-g", "*.java", "-g", "!**/target/**", "-g", "!**/build/**", "-e", `^[ \\t]*((public|protected|private|abstract|final|static|sealed|non-sealed|strictfp)[ \\t]+)*(class|interface|enum|record)[ \\t]+\\w+[^{;=]*?\\b(implements|extends|permits)\\s[^{;=]*\\b${name}\\b`]);
  return out ? out.split("\n").sort() : [];
}

/** Transitive implementors and subclasses by type-header text, up to 4 levels (type name = file name). */
export function implementorFiles(root: string, name: string): string[] {
  const seen = new Set<string>();
  let level = [name];
  for (let i = 0; i < 4 && level.length; i++) {
    const next: string[] = [];
    for (const n of level) {
      for (const f of directImplementors(root, n)) {
        if (seen.has(f)) continue;
        seen.add(f);
        next.push(f.split("/").pop()!.replace(/\.java$/, ""));
      }
    }
    level = next;
  }
  return [...seen].sort();
}

function pos(root: string, file: string, line: number, name: string) {
  const text = readFileSync(join(root, file), "utf8").split("\n")[line] ?? "";
  const m = new RegExp(`\\b${name}\\b`).exec(text);
  return m ? m.index : -1;
}

/** A usage site in another file (other module first): returns file + 0-based line/col of the word. */
export function usageSite(root: string, sym: JSym): { file: string; line: number; col: number } | undefined {
  const pat = sym.kind === "method" ? `\\.${sym.name}\\(` : `\\b${sym.name}\\b`;
  const out = rg(root, ["-n", "--no-heading", "-g", "*.java", "-g", "!**/target/**", "-g", "!**/build/**", "-e", pat]);
  const declMod = moduleOf(root, sym.file);
  let best: { file: string; line: number; col: number; other: boolean } | undefined;
  for (const l of out ? out.split("\n") : []) {
    const m = /^(.*?):(\d+):(.*)$/.exec(l);
    if (!m || m[1] === sym.file) continue;
    if (/^\s*(\*|\/\/|\/\*|import\s|package\s)/.test(m[3]!)) continue;
    const line = Number(m[2]) - 1;
    const col = pos(root, m[1]!, line, sym.name);
    if (col < 0) continue;
    const other = moduleOf(root, m[1]!) !== declMod;
    if (!best || (other && !best.other)) best = { file: m[1]!, line, col, other };
    if (best.other) break;
  }
  return best && { file: best.file, line: best.line, col: best.col };
}

// Names that collide across unrelated types make a word-search ground truth meaningless.
const GENERIC = /^(Builder|Factory|Version|Config|Configuration|Context|Utils?|Helper|Handler|Provider|Entry|Key|Value|Node|Type|Name|Result|Event|Options?|Settings?|Constants?)$/;

/** Pick an interface with implementors in several modules, one of its methods, and a widely used class. */
export function autoPick(root: string): JSym[] {
  // Interfaces
  const decl = rg(root, ["-n", "--no-heading", ...GLOBS, "-e", "^\\s*public\\s+(sealed\\s+)?interface\\s+\\w+"]);
  const ifaces: JSym[] = [];
  for (const l of decl ? decl.split("\n") : []) {
    const m = /^(.*?):(\d+):\s*public\s+(?:sealed\s+)?interface\s+(\w+)/.exec(l);
    if (m) ifaces.push({ kind: "interface", name: m[3]!, file: m[1]!, line: Number(m[2]) - 1, col: pos(root, m[1]!, Number(m[2]) - 1, m[3]!) });
  }
  // One pass: header text after extends/implements per file -> names
  const headers = rg(root, ["-U", "-o", "--no-heading", ...GLOBS, "-e", "(implements|extends)[^{;]*"]);
  const byName = new Map<string, Set<string>>();
  let curFile = "";
  for (const l of headers ? headers.split("\n") : []) {
    const m = /^(.*\.java):(.*)$/.exec(l);
    const text = m ? ((curFile = m[1]!), m[2]!) : l;
    for (const n of text.split(/[\s,<>]+/)) if (/^[A-Z]\w+$/.test(n)) (byName.get(n) ?? byName.set(n, new Set()).get(n)!).add(curFile);
  }
  let bestI: { sym: JSym; mods: number; n: number } | undefined;
  for (const s of ifaces) {
    const files = [...(byName.get(s.name) ?? [])].filter((f) => f !== s.file);
    const mods = new Set(files.map((f) => moduleOf(root, f))).size;
    if (files.length < 2 || files.length > 150 || GENERIC.test(s.name)) continue;
    if (!bestI || mods > bestI.mods || (mods === bestI.mods && files.length > bestI.n)) bestI = { sym: s, mods, n: files.length };
  }
  const out: JSym[] = [];
  if (bestI) {
    out.push(bestI.sym);
    // First abstract method of that interface with a rare-ish name
    const text = readFileSync(join(root, bestI.sym.file), "utf8").split("\n");
    for (let i = bestI.sym.line + 1; i < text.length; i++) {
      const m = /^\s+(?!default|static|private|return|import|package)[\w<>\[\], ?.]+\s+(\w+)\([^)]*\)[^{]*;\s*$/.exec(text[i]!);
      if (m && !/^(get|set|is|to|equals|hashCode)$/.test(m[1]!)) {
        const n = wordFiles(root, m[1]!).length;
        if (n >= 3 && n <= 120) {
          out.push({ kind: "method", name: m[1]!, file: bestI.sym.file, line: i, col: pos(root, bestI.sym.file, i, m[1]!) });
          break;
        }
      }
    }
  }
  // A widely used class
  const cdecl = rg(root, ["-n", "--no-heading", ...GLOBS, "-e", "^public\\s+(final\\s+|abstract\\s+)?class\\s+\\w+"]);
  const classes: JSym[] = [];
  for (const l of cdecl ? cdecl.split("\n") : []) {
    const m = /^(.*?):(\d+):public\s+(?:final\s+|abstract\s+)?class\s+(\w+)/.exec(l);
    if (m) classes.push({ kind: "class", name: m[3]!, file: m[1]!, line: Number(m[2]) - 1, col: pos(root, m[1]!, Number(m[2]) - 1, m[3]!) });
  }
  let bestC: { sym: JSym; mods: number; n: number } | undefined;
  for (const s of classes.slice(0, 600)) {
    if (s.name.length < 6 || GENERIC.test(s.name)) continue;
    const files = wordFiles(root, s.name);
    const mods = new Set(files.map((f) => moduleOf(root, f))).size;
    if (files.length < 10 || files.length > 250) continue;
    if (!bestC || mods > bestC.mods || (mods === bestC.mods && files.length > bestC.n)) bestC = { sym: s, mods, n: files.length };
  }
  if (bestC) out.push(bestC.sym);
  return out;
}
