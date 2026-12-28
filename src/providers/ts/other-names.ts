import { dirname, join } from "../../core/paths";
import type { Runtime } from "../../runtime";
import type { ExportedAs, ModuleUses, ScanView } from "../types";
import { targetsOf } from "./module-paths";
import { configFiles, configReader, packageOf } from "./project-configs";

const NAME = /[\p{ID_Continue}$\u200c\u200d]+/uy;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const uncommented = (s: string) => s.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n\r]*/g, " ");

/** Text before the name that makes it what the module stands for. */
const AS_MODULE =
  /(?:^|[^\w$.])(?:export\s+default|export\s*=|module\.exports\s*=)\s*(?:(?:async|abstract|declare)\s+)*(?:function\s*\*?\s*|(?:class|interface|enum)\s+)?$/;
/** `exports.other = name`, and the `other` in it. */
const AS_MEMBER =
  /(?:^|[^\w$.])(?:module\.)?exports\.([\w$]+)\s*=\s*(?:(?:async\s+)?function\s*\*?\s*|class\s+)?$/;
const MEMBER = /(?:^|[^\w$.])(?:module\.)?exports\.$/;
/** Most text looked at before a name: these statements are short. */
const LEAD = 200;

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

function exportedAt(text: string, offset: number): ExportedAs | undefined {
  NAME.lastIndex = offset;
  const name = NAME.exec(text)?.[0];
  if (name === undefined) return undefined;
  const end = offset + name.length;
  if (inExportList(text, offset)) {
    const after = uncommented(text.slice(end, end + LEAD));
    const as = /^\s+as\s+(?:(["'])(.+?)\1|([\p{ID_Continue}$]+))/u.exec(after);
    const out = as?.[2] ?? as?.[3] ?? name;
    return out === "default" ? "module" : { name: out };
  }
  const lead = text.slice(Math.max(0, offset - LEAD), offset);
  if (AS_MODULE.test(lead)) {
    // `export default name()` and `export default name.x` export something else.
    const declared = /(?:function\s*\*?|class|interface|enum)\s*$/.test(lead);
    return declared || !/^\s*[.([]/.test(text.slice(end, end + LEAD)) ? "module" : undefined;
  }
  const member = AS_MEMBER.exec(lead)?.[1] ?? (MEMBER.test(lead) ? name : undefined);
  return member === undefined ? undefined : { name: member };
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

/** The names of the module at `relPath` that hold no path to it: by its package, by `paths`. */
async function givenNames(
  runtime: Runtime,
  root: string,
  scan: ScanView & { candidates: readonly string[] },
  relPath: string,
): Promise<string[]> {
  const out: string[] = [];
  const file = withoutExt(relPath);
  const pkg = await packageOf(runtime, root, relPath);
  if (pkg) {
    const inside = (rel: string) =>
      withoutExt(pkg.dir === "" ? rel : rel.slice(pkg.dir.length + 1));
    const own = inside(relPath);
    const sources = scan.candidates
      .filter((rel) => pkg.dir === "" || rel.startsWith(`${pkg.dir}/`))
      .map(inside);
    for (const { key, target } of entriesOf(pkg.data)) {
      const to = withoutExt(target).replace(/\/$/, "");
      const star = starOf(to, own) ?? starOf(`${to}/index`, own);
      if (star !== undefined) out.push(pkg.name + key.replace("*", star));
      // Built files: the source has the same name, or, for a bundle, is not known.
      else if (!to.includes("*") && !sources.some((s) => s === to || s === `${to}/index`)) {
        const base = baseOf(to);
        if (base === baseOf(own) || !sources.some((s) => baseOf(s) === base))
          out.push(pkg.name + key);
      }
    }
  }
  const configs = await configReader(runtime, root)(configFiles(scan.listings));
  for (const { key, target } of configs.flatMap((c) => c.paths)) {
    const to = withoutExt(target);
    const star = starOf(to, file) ?? starOf(`${to}/index`, file);
    if (star !== undefined) out.push(key.replace("*", star));
  }
  return [...new Set(out)];
}

/**
 * See `LanguageProvider.moduleUses`. A string names the module when it is one of its given names, a
 * relative path that leads to it, or another path that ends in its file name (in the name of its
 * folder for an index file). The last form may count a file too many, never one too few.
 */
export async function tsModuleUses(
  runtime: Runtime,
  root: string,
  scan: ScanView & { candidates: readonly string[] },
  relPath: string,
): Promise<ModuleUses> {
  const abs = join(root, relPath);
  const stem = baseOf(withoutExt(relPath));
  const index = stem === "index";
  const folder = baseOf(dirname(relPath));
  const last = index ? `(?:index${folder === "." ? "" : `|${escape(folder)}`})` : escape(stem);
  const given = (await givenNames(runtime, root, scan, relPath)).map(escape);
  const strings = new RegExp(
    `(["'\`])(${[
      `(?:[^"'\`\\s]*[/#@~])?${last}(?:\\.[cm]?[jt]sx?)?/?`,
      ...(index ? ["\\.\\.?(?:/\\.\\.)*/?"] : []),
      ...given,
    ].join("|")})\\1`,
    "g",
  );
  return (text, file) =>
    [...text.matchAll(strings)].filter(([, , s = ""]) =>
      /^\.\.?(?:\/|$)/.test(s) ? targetsOf(file, s).includes(abs) : true,
    ).length;
}
