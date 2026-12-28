// Small readers for the config files of language providers: JSON with comments, and the
// path globs of `include` / `exclude` lists. Path logic only, no language details.

/** Index just past the JSON string that starts at `i`. */
function stringEnd(text: string, i: number): number {
  let j = i + 1;
  while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
  return j + 1;
}

/** Parses JSON with a BOM, comments and trailing commas (tsconfig.json, jsconfig.json). */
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

/** The string items of a JSON value that should be a list of strings. */
export const stringList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : [];

const segment = (part: string) =>
  part
    .split("")
    .map((ch) =>
      ch === "*" ? "[^/]*" : ch === "?" ? "[^/]" : ch.replace(/[.+^${}()|[\]\\]/g, "\\$&"),
    )
    .join("");

export interface GlobOptions {
  /**
   * A last part with a wildcard names files only (a tsconfig `include`: `src/*` holds the files
   * of `src`, not those of its sub-folders). Default: it may name a folder too.
   */
  wildcardLeafIsFile?: boolean;
  /** Match without case, as the servers do on a case-insensitive file system. */
  ignoreCase?: boolean;
}

/** True on the platforms whose default file system ignores case (macOS, Windows). */
export const caseInsensitivePlatform = (platform: string) =>
  platform === "darwin" || platform === "win32";

/**
 * Compiles one `include` / `exclude` entry of a config in the folder `base` (relative to the
 * root, "" is the root) into a test of root-relative paths. The entry may be a path or a glob
 * (`*` and `?` within one folder name, `**` for any folders). It matches a path when it names
 * the path or a folder above it (see `wildcardLeafIsFile`). Undefined when the entry cannot be
 * read: empty, absolute, or above the root.
 */
export function configGlob(
  base: string,
  entry: string,
  opts: GlobOptions = {},
): RegExp | undefined {
  const raw = entry.replace(/\\/g, "/").trim();
  if (raw === "" || raw.startsWith("/") || /^[a-z]:/i.test(raw)) return undefined;
  const parts: string[] = base === "" ? [] : base.split("/");
  for (const part of raw.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      const last = parts.pop();
      if (last === undefined || /[*?]/.test(last)) return undefined;
      continue;
    }
    parts.push(part);
  }
  const flags = opts.ignoreCase ? "i" : "";
  if (parts.length === 0) return new RegExp("^", flags);
  let re = "^";
  parts.forEach((part, i) => {
    const last = i === parts.length - 1;
    if (part === "**") re += last ? ".*" : "(?:[^/]+/)*";
    else re += segment(part) + (last ? "" : "/");
  });
  const leafIsFile = opts.wildcardLeafIsFile && /[*?]/.test(parts[parts.length - 1] as string);
  return new RegExp(`${re}${leafIsFile ? "" : "(?:/.*)?"}$`, flags);
}

/** Reads `a.b.c` from a nested settings object (a `workspace/configuration` answer). */
export function getSection(
  settings: Record<string, unknown>,
  section: string | undefined,
): unknown {
  // vtsls asks for everything with an empty name.
  if (!section) return settings;
  let cur: unknown = settings;
  for (const part of section.split(".")) {
    if (typeof cur !== "object" || cur === null || !(part in cur)) return null;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}
