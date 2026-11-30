import { join } from "../../core/paths";
import type { Runtime } from "../../runtime";
import type { DirListing } from "../types";

/** A sibling config that holds the tests: `tsconfig.test.json`, `tsconfig.spec.node.json`, `tsconfig.vitest.json`. */
const TEST_CONFIG =
  /^tsconfig\.(?:[\w-]+[.-])?(?:tests?|specs?|e2e|vitest|jest)(?:[.-][\w-]+)?\.json$/i;
/** A path or glob that names tests: `test`, `src/**\/*.spec.ts`, `__tests__`. */
const TEST_WORD = /(?:^|[^a-z0-9])(?:tests?|specs?|e2e|__tests__)(?:[^a-z0-9]|$)/i;
const TEST_DIR = /^(?:tests?|specs?|e2e|__tests__)$/i;

/** Parses tsconfig text: JSON with comments and trailing commas. */
export function parseJsonc(text: string): unknown {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (c === "/" && text[i + 1] === "/") {
      const j = text.indexOf("\n", i);
      i = j < 0 ? text.length : j;
    } else if (c === "/" && text[i + 1] === "*") {
      const j = text.indexOf("*/", i + 2);
      i = j < 0 ? text.length : j + 2;
    } else {
      out += c;
      i++;
    }
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : [];
const baseName = (p: string) => p.replace(/\/+$/, "").split("/").pop() ?? "";

/** Config names that `references` or `extends` link to. */
function linkedConfigs(cfg: Record<string, unknown>): Set<string> {
  const out = new Set<string>();
  const add = (p: string) => {
    const b = baseName(p);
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
 * or its `include` misses a test folder of the package. With no `include` and no `files`
 * it owns every file under it.
 */
function leavesTestsOut(cfg: Record<string, unknown>, dirs: readonly string[]): boolean {
  if (strings(cfg.exclude).some((e) => TEST_WORD.test(e))) return true;
  if (!Array.isArray(cfg.include)) return Array.isArray(cfg.files);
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
  await Promise.all(
    todo.map(async ([rel, l]) => {
      try {
        const text = await runtime.readFile(
          join(rel === "" ? root : join(root, rel), "tsconfig.json"),
        );
        const cfg = parseJsonc(text);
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
  return out;
}
