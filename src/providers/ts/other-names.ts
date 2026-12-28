import { dirname, join, resolve } from "../../core/paths";
import type { Runtime } from "../../runtime";
import type { ExportedAs, ModuleUses, ScanView } from "../types";
import { targetsOf } from "./module-paths";
import { configFiles, configReader, holds, packageNames, packagesOf } from "./project-configs";

const NAME = /[\p{ID_Continue}$\u200c\u200d]+/uy;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const uncommented = (s: string) => s.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n\r]*/g, " ");

/** Text before the name that makes it what the module stands for. */
const AS_MODULE =
  /(?:^|[^\w$.])export(?:\s+default|\s*=)\s*(?:(?:async|abstract|declare)\s+)*(?:function\s*\*?\s*|(?:class|interface|enum)\s+)?$/;
/** Words between an assignment and the name of what it assigns. */
const DECLARES = /(?:(?:async\s+)?function\s*\*?\s*|class\s+)$/;
/** One `module.exports =`, `exports =` or `exports.other =`, and the `other` in it. */
const ASSIGNS = /(?:^|[^\w$.])(?:(module\.)?exports(?:\.([\w$]+))?)\s*=\s*$/;
const MEMBER = /(?:^|[^\w$.])(?:module\.)?exports\.$/;
/** Most text looked at before a name: these statements are short. */
const LEAD = 200;
/** Files read at once. */
const BATCH = 64;

/** True when `offset` is inside the braces of an `export { … }`. */
function inExportList(text: string, offset: number): boolean {
  const start = /export(?:\s+type)?\s*\{/y;
  for (let at = text.lastIndexOf("export", offset - 1); at >= 0;) {
    start.lastIndex = at;
    if (start.test(text) && start.lastIndex <= offset)
      return !uncommented(text.slice(start.lastIndex, offset)).includes("}");
    // A name in the list may hold the word too; a statement before the list ends the search.
    if (/^export\s+(?:default|const|let|var|function|class|\*)/.test(text.slice(at, at + 40)))
      return false;
    at = at === 0 ? -1 : text.lastIndexOf("export", at - 1);
  }
  return false;
}

/** See `LanguageProvider.exportedAs`. */
export function tsExportedAs(text: string) {
  if (!text.includes("export")) return undefined;
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return (line: number, column: number) => exportedAt(text, (starts[line] ?? 0) + column);
}

/** The name `default` is the module itself. */
const asName = (name: string): ExportedAs => (name === "default" ? "module" : { name });

/** What `lead` assigns to, also in a chain: `module.exports = exports.b = `. */
function assigned(lead: string): ExportedAs[] {
  const out: ExportedAs[] = [];
  for (let m = ASSIGNS.exec(lead.replace(DECLARES, "")); m; m = ASSIGNS.exec(lead)) {
    // A bare `exports = x` exports nothing: only the local variable changes.
    if (m[2] !== undefined) out.push(asName(m[2]));
    else if (m[1] !== undefined) out.push("module");
    // The character before belongs to the text that is left: it may end the assignment before.
    lead = m.input.slice(0, m.index + (/^[^\w$.]/.test(m[0]) ? 1 : 0));
  }
  return out;
}

function exportedAt(text: string, offset: number): ExportedAs[] {
  NAME.lastIndex = offset;
  const name = NAME.exec(text)?.[0];
  if (name === undefined) return [];
  const end = offset + name.length;
  if (inExportList(text, offset)) {
    const after = uncommented(text.slice(end, end + LEAD));
    const as = /^\s+as\s+(?:(["'])(.+?)\1|([\p{ID_Continue}$]+))/u.exec(after);
    return [asName(as?.[2] ?? as?.[3] ?? name)];
  }
  const lead = text.slice(Math.max(0, offset - LEAD), offset);
  if (MEMBER.test(lead)) return [asName(name)];
  const out: ExportedAs[] = AS_MODULE.test(lead) ? ["module"] : assigned(lead);
  // `export default name()` and `exports.x = name.y` export something else.
  const declared = /(?:function\s*\*?|class|interface|enum)\s*$/.test(lead);
  return declared || !/^\s*[.([]/.test(text.slice(end, end + LEAD)) ? out : [];
}

const withoutExt = (path: string) => path.replace(/(?:\.d)?\.[cm]?[jt]sx?$/, "");
const baseOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** What `*` stands for when `pattern` (at most one `*`) matches `path`; "" without a `*`. */
function starOf(pattern: string, path: string): string | undefined {
  const [head = "", tail] = pattern.split("*");
  if (tail === undefined) return pattern === path ? "" : undefined;
  if (!path.startsWith(head) || !path.endsWith(tail) || path.length < head.length + tail.length)
    return undefined;
  return path.slice(head.length, path.length - tail.length);
}

/** `key` and `target` as pairs of a `package.json`: the subpaths of `exports`, `main` and its like. */
function entriesOf(data: Record<string, unknown>): { key: string; target: string }[] {
  const out: { key: string; target: string }[] = [];
  const walk = (key: string, value: unknown) => {
    if (typeof value === "string") out.push({ key, target: value.replace(/^\.\//, "") });
    else if (value && typeof value === "object")
      // The keys of `exports` are subpaths (`.`, `./x`) or conditions.
      for (const [k, v] of Object.entries(value)) walk(k.startsWith(".") ? k.slice(1) : key, v);
  };
  walk("", data.exports);
  for (const k of ["main", "module", "types", "typings", "browser", "source"])
    if (typeof data[k] === "string") walk("", data[k]);
  return out.length > 0 ? out : [{ key: "", target: "index" }];
}

/** The `imports` of a `package.json` (`#db`) with each path they can lead to. */
function importsOf(data: Record<string, unknown>): { key: string; target: string }[] {
  const targets = (value: unknown): string[] =>
    typeof value === "string"
      ? [value.replace(/^\.\//, "")]
      : value && typeof value === "object"
        ? Object.values(value).flatMap(targets)
        : [];
  return Object.entries((data.imports ?? {}) as object).flatMap(([key, value]) =>
    targets(value).map((target) => ({ key, target })),
  );
}

/** What leads to a module without its path: names, and folders of a package that it is the entry of. */
interface Given {
  names: string[];
  /** Absolute paths. */
  folders: string[];
  /** Names of other packages: a path that starts with one leads into that package. */
  foreign: ReadonlySet<string>;
}

/** The package that a bare path starts with: `@a/b` of `@a/b/c`, `x` of `x/y`. */
const packageIn = (path: string) => /^(?:@[^/]+\/)?[^/]+/.exec(path)?.[0] ?? path;

/** See `Given`: by the packages of the module at `relPath`, and by `paths`. */
async function givenNames(
  runtime: Runtime,
  root: string,
  scan: ScanView & { candidates: readonly string[] },
  relPath: string,
): Promise<Given> {
  const out: string[] = [];
  const folders: string[] = [];
  const file = withoutExt(relPath);
  const own = await packagesOf(runtime, root, relPath);
  for (const pkg of own) {
    const add = (key: string) => {
      if (pkg.name !== undefined) out.push(pkg.name + key);
      if (key === "") folders.push(join(root, pkg.dir));
    };
    const inside = (rel: string) =>
      withoutExt(pkg.dir === "" ? rel : rel.slice(pkg.dir.length + 1));
    const self = inside(relPath);
    const sources = scan.candidates
      .filter((rel) => pkg.dir === "" || rel.startsWith(`${pkg.dir}/`))
      .map(inside);
    for (const { key, target } of entriesOf(pkg.data)) {
      const to = withoutExt(target).replace(/\/$/, "");
      const star = starOf(to, self) ?? starOf(`${to}/index`, self);
      if (star !== undefined) add(key.replace("*", star));
      // Built files: the source has the same name, or, for a bundle, is not known.
      else if (!to.includes("*") && !sources.some((s) => s === to || s === `${to}/index`)) {
        const base = baseOf(to);
        if (base === baseOf(self) || !sources.some((s) => baseOf(s) === base)) add(key);
      }
    }
    for (const { key, target } of importsOf(pkg.data)) {
      const star = starOf(withoutExt(target), self);
      if (star !== undefined) out.push(key.replace("*", star));
    }
  }
  const configs = await configReader(runtime, root)(configFiles(scan.listings));
  for (const { baseUrl } of configs)
    if (baseUrl !== undefined && holds(baseUrl, file)) {
      const from = baseUrl === "" ? file : file.slice(baseUrl.length + 1);
      out.push(from, ...(from.endsWith("/index") ? [from.slice(0, -"/index".length)] : []));
    }
  for (const { key, target } of configs.flatMap((c) => c.paths)) {
    const to = withoutExt(target);
    const star = starOf(to, file) ?? starOf(`${to}/index`, file);
    if (star !== undefined) out.push(key.replace("*", star));
  }
  const foreign = await packageNames(runtime, root, scan);
  for (const { name } of own) if (name !== undefined) foreign.delete(name);
  return { names: [...new Set(out)], folders, foreign };
}

/**
 * See `LanguageProvider.moduleUses`. A string names the module when it is one of its given names, a
 * relative path that leads to it, or another path that ends in its file name (in the name of its
 * folder for an index file) and does not start with the name of another package. The last form is for
 * aliases of a bundler: it may count a file too many.
 */
export async function tsModuleUses(
  runtime: Runtime,
  root: string,
  scan: ScanView & { candidates: readonly string[] },
  relPath: string,
  asDefault = false,
): Promise<ModuleUses> {
  const abs = join(root, relPath);
  const stem = baseOf(withoutExt(relPath));
  const index = stem === "index";
  const folder = baseOf(dirname(relPath));
  const last = index ? `(?:index${folder === "." ? "" : `|${escape(folder)}`})` : escape(stem);
  const { names, folders, foreign } = await givenNames(runtime, root, scan, relPath);
  const strings = new RegExp(
    `(["'\`])(${[
      `[^"'\`\\s]*[/#@~]${last}(?:\\.[cm]?[jt]sx?)?/?`,
      ...(index ? ["\\.\\.?(?:/\\.\\.)*/?"] : []),
      // The entry of a package: any relative path may be its folder.
      ...(folders.length > 0 ? ["\\.\\.?(?:/[^\"'`\\s]*)?"] : []),
      ...names.map(escape),
    ].join("|")})\\1`,
    "g",
  );
  const uses = (text: string, file: string) =>
    [...text.matchAll(strings)].filter(([, , s = ""]) =>
      /^\.\.?(?:\/|$)/.test(s)
        ? targetsOf(file, s).includes(abs) || folders.includes(resolve(dirname(file), s))
        : names.includes(s) || !foreign.has(packageIn(s)),
    );
  const count: ModuleUses = Object.assign((text: string, file: string) => uses(text, file).length, {
    names,
  });
  if (!asDefault || !(await exportsNamespace(runtime, root, scan.candidates, uses))) return count;
  return (text, file) => count(text, file) + (text.match(DEFAULT_MEMBER)?.length ?? 0);
}

/** `ns.default` and `{ default: x }`: a default export taken from an object. */
const DEFAULT_MEMBER = /\.\s*default\b|\bdefault\s*:\s*[\w$]+\s*[,}=]/g;
const NAMESPACE = /(export|import)\s*\*\s*as\s+([\w$]+)\s+from\s*$/;

/** True when a file exports all of the module as one object: who uses that need not name the module. */
async function exportsNamespace(
  runtime: Runtime,
  root: string,
  files: readonly string[],
  uses: (text: string, file: string) => { index: number }[],
): Promise<boolean> {
  for (let i = 0; i < files.length; i += BATCH) {
    const found = await Promise.all(
      files.slice(i, i + BATCH).map(async (rel) => {
        const path = join(root, rel);
        // One that cannot be read is named in the answer.
        const text = await runtime.readFile(path).catch(() => "");
        if (!/\*\s*as\s/.test(text)) return false;
        return uses(text, path).some(({ index }) => {
          const [, word, name = ""] =
            NAMESPACE.exec(text.slice(Math.max(0, index - LEAD), index)) ?? [];
          if (word !== "import") return word === "export";
          return new RegExp(
            `\\bexport\\s*(?:\\{[^}]*(?<![\\w$])|default\\s+)${escape(name)}(?![\\w$])`,
          ).test(text);
        });
      }),
    );
    if (found.includes(true)) return true;
  }
  return false;
}
