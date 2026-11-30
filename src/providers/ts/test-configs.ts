import { join } from "../../core/paths";
import type { Runtime } from "../../runtime";
import type { DirListing } from "../types";

/**
 * A sibling config that holds the tests: `tsconfig.test.json`, `tsconfig.lib.node.spec.json`,
 * `tsconfig.vitest.json`. A dot or dash must sit around the word, so `tsconfig.latest.json`
 * is not one.
 */
const TEST_CONFIG =
  /^tsconfig\.(?:[\w-]+?[.-])*?(?:tests?|specs?|e2e|vitest|jest|unittest|testing)(?:[.-][\w-]+)*\.json$/i;
/** A path or glob that names tests: `test`, `src/**\/*.spec.ts`, `__tests__`. */
const TEST_WORD = /(?:^|[^a-z0-9])(?:tests?|specs?|e2e|__tests__)(?:[^a-z0-9]|$)/i;
const TEST_DIR = /^(?:tests?|specs?|e2e|__tests__)$/i;
const BATCH = 64;

/** Index just past the JSON string that starts at `i`. */
function stringEnd(text: string, i: number): number {
  let j = i + 1;
  while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
  return j + 1;
}

/** Parses tsconfig text: JSON with a BOM, comments and trailing commas. */
export function parseJsonc(raw: string): unknown {
  const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  let out = "";
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '"') {
      const j = stringEnd(text, i);
      out += text.slice(i, j);
      i = j;
    } else if (c === "/" && text[i + 1] === "/") {
      const j = text.indexOf("\n", i);
      i = j < 0 ? text.length : j;
    } else if (c === "/" && text[i + 1] === "*") {
      const j = text.indexOf("*/", i + 2);
      i = j < 0 ? text.length : j + 2;
    } else if (c === "," && /^\s*(?:[}\]]|\/[/*])/.test(text.slice(i + 1, i + 200))) {
      // A trailing comma, or a comma before a comment: drop it if only a close follows.
      let j = i + 1;
      for (;;) {
        while (j < text.length && /\s/.test(text[j] as string)) j++;
        if (text.startsWith("//", j)) {
          const e = text.indexOf("\n", j);
          j = e < 0 ? text.length : e;
        } else if (text.startsWith("/*", j)) {
          const e = text.indexOf("*/", j + 2);
          j = e < 0 ? text.length : e + 2;
        } else break;
      }
      if (text[j] !== "}" && text[j] !== "]") out += c;
      i++;
    } else {
      out += c;
      i++;
    }
  }
  return JSON.parse(out);
}

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : [];

/** Sibling config names that `references` or `extends` link to (`./x.json`, `x.json`). */
function linkedConfigs(cfg: Record<string, unknown>): Set<string> {
  const out = new Set<string>();
  const add = (p: string) => {
    const b = p.replace(/\\/g, "/").replace(/^(?:\.\/)+/, "");
    if (b === "" || b.includes("/")) return;
    out.add(b);
    out.add(`${b}.json`);
  };
  if (Array.isArray(cfg.references)) {
    for (const r of cfg.references) {
      const path = (r as { path?: unknown } | null)?.path;
      if (typeof path === "string") add(path);
    }
  }
  if (typeof cfg.extends === "string") add(cfg.extends);
  for (const e of strings(cfg.extends)) add(e);
  return out;
}

/**
 * True when tsconfig.json leaves (some) tests out: it excludes them, it lists `files` only,
 * it may inherit an `include` (`extends`, not read here), or its `include` misses a test
 * folder of the package. With no `include`, `files` or `extends` it owns every file under it.
 */
function leavesTestsOut(cfg: Record<string, unknown>, dirs: readonly string[]): boolean {
  if (strings(cfg.exclude).some((e) => TEST_WORD.test(e))) return true;
  if (!Array.isArray(cfg.include)) return Array.isArray(cfg.files) || cfg.extends !== undefined;
  const roots = strings(cfg.include).map((p) => p.replace(/^\.\//, "").split("/")[0] ?? "");
  if (roots.some((r) => r === "" || r === "." || r.includes("*"))) return false;
  return dirs.some((d) => TEST_DIR.test(d) && !roots.includes(d));
}

/**
 * Package folders where tsconfig.json leaves the tests out and does not link the test config
 * that holds them (no `references` or `extends` entry). tsserver finds a file's project by the
 * nearest tsconfig.json only, so such a test file is an inferred project of its own, and the
 * other test files stay invisible until they are open too. Only folders with a test config
 * are read, so the cost is one small file per such folder.
 */
export async function isolatedTsDirs(
  runtime: Runtime,
  root: string,
  listings: ReadonlyMap<string, DirListing>,
): Promise<ReadonlySet<string>> {
  const out = new Set<string>();
  const todo = [...listings].filter(
    ([, l]) => l.files.includes("tsconfig.json") && l.files.some((n) => TEST_CONFIG.test(n)),
  );
  for (let i = 0; i < todo.length; i += BATCH) {
    await Promise.all(
      todo.slice(i, i + BATCH).map(async ([rel, l]) => {
        try {
          const dir = rel === "" ? root : join(root, rel);
          const cfg = parseJsonc(await runtime.readFile(join(dir, "tsconfig.json")));
          if (cfg === null || typeof cfg !== "object" || Array.isArray(cfg)) return;
          const main = cfg as Record<string, unknown>;
          const linked = linkedConfigs(main);
          const unlinked = l.files.filter((n) => TEST_CONFIG.test(n) && !linked.has(n));
          if (unlinked.length > 0 && leavesTestsOut(main, l.dirs)) out.add(rel);
        } catch {
          // An unreadable or broken tsconfig.json: a plain package.
        }
      }),
    );
  }
  return out;
}
