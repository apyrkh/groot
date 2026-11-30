import { join } from "../../core/paths";
import type { Runtime } from "../../runtime";
import { configGlob, parseJsonc } from "../config-files";
import type { FileScopeTest } from "../types";

/** The `include` and `exclude` lists of a pyright config; a missing key is undefined. */
export interface PyPaths {
  include?: string[];
  exclude?: string[];
}

const strings = (v: unknown): string[] | undefined =>
  Array.isArray(v) && v.every((s) => typeof s === "string") ? (v as string[]) : undefined;

/** The two lists of a parsed config object; undefined when one is there but not a string list. */
function pathsOf(cfg: Record<string, unknown>): PyPaths | undefined {
  const out: PyPaths = {};
  for (const key of ["include", "exclude"] as const) {
    if (cfg[key] === undefined) continue;
    const list = strings(cfg[key]);
    if (!list) return undefined;
    out[key] = list;
  }
  return out;
}

class TomlError extends Error {}

/**
 * A small TOML reader: enough to walk a pyproject.toml and keep the values under `tool.*`.
 * Strings, arrays, inline tables and bare values are read; dates and numbers stay text.
 * Throws a TomlError on text it cannot read.
 */
class Toml {
  private i = 0;
  readonly values = new Map<string, unknown>();
  readonly tables = new Set<string>();

  constructor(private readonly s: string) {}

  parse(): this {
    let table = "";
    for (;;) {
      this.blank();
      if (this.i >= this.s.length) return this;
      if (this.s[this.i] === "[") {
        const many = this.s[this.i + 1] === "[";
        this.i += many ? 2 : 1;
        this.spaces();
        table = this.key();
        this.spaces();
        if (!this.s.startsWith(many ? "]]" : "]", this.i)) throw new TomlError("table header");
        this.i += many ? 2 : 1;
        this.tables.add(table);
      } else {
        const key = this.key();
        this.spaces();
        if (this.s[this.i] !== "=") throw new TomlError("expected =");
        this.i++;
        this.spaces();
        const full = table === "" ? key : `${table}.${key}`;
        this.values.set(full, this.value());
      }
      this.spaces();
      if (this.s[this.i] === "#") this.comment();
      const c = this.s[this.i];
      if (c !== undefined && c !== "\n" && c !== "\r") throw new TomlError("expected end of line");
    }
  }

  private spaces() {
    while (this.s[this.i] === " " || this.s[this.i] === "\t") this.i++;
  }

  private comment() {
    const end = this.s.indexOf("\n", this.i);
    this.i = end < 0 ? this.s.length : end;
  }

  /** Spaces, comments and line ends. */
  private blank() {
    for (;;) {
      this.spaces();
      const c = this.s[this.i];
      if (c === "#") this.comment();
      else if (c === "\n" || c === "\r") this.i++;
      else return;
    }
  }

  /** A dotted key, with bare and quoted parts. */
  private key(): string {
    const parts: string[] = [];
    for (;;) {
      this.spaces();
      const c = this.s[this.i];
      if (c === '"' || c === "'") parts.push(this.string());
      else {
        const m = /^[A-Za-z0-9_-]+/.exec(this.s.slice(this.i, this.i + 256));
        if (!m) throw new TomlError("key");
        parts.push(m[0]);
        this.i += m[0].length;
      }
      this.spaces();
      if (this.s[this.i] !== ".") return parts.join(".");
      this.i++;
    }
  }

  private string(): string {
    const s = this.s;
    const q = s[this.i] as string;
    const multi = s.startsWith(q.repeat(3), this.i);
    this.i += multi ? 3 : 1;
    let out = "";
    for (;;) {
      if (this.i >= s.length) throw new TomlError("open string");
      const c = s[this.i] as string;
      if (multi ? s.startsWith(q.repeat(3), this.i) : c === q) {
        this.i += multi ? 3 : 1;
        // Up to two more quotes right before the closing three are part of the text.
        for (let k = 0; multi && k < 2 && s[this.i] === q; k++) {
          out += q;
          this.i++;
        }
        return out;
      }
      if (!multi && (c === "\n" || c === "\r")) throw new TomlError("line end in string");
      if (q === '"' && c === "\\") {
        const e = s[this.i + 1];
        const map: Record<string, string> = { n: "\n", t: "\t", r: "\r", '"': '"', "\\": "\\" };
        if (e === undefined) throw new TomlError("open string");
        out += map[e] ?? e;
        this.i += 2;
        continue;
      }
      out += c;
      this.i++;
    }
  }

  private value(): unknown {
    const c = this.s[this.i];
    if (c === '"' || c === "'") return this.string();
    if (c === "[") {
      this.i++;
      const out: unknown[] = [];
      for (;;) {
        this.blank();
        if (this.s[this.i] === "]") break;
        out.push(this.value());
        this.blank();
        if (this.s[this.i] === ",") this.i++;
        else if (this.s[this.i] !== "]") throw new TomlError("array");
      }
      this.i++;
      return out;
    }
    if (c === "{") {
      this.i++;
      const out: Record<string, unknown> = {};
      for (;;) {
        this.spaces();
        if (this.s[this.i] === "}") break;
        const key = this.key();
        this.spaces();
        if (this.s[this.i] !== "=") throw new TomlError("inline table");
        this.i++;
        this.spaces();
        out[key] = this.value();
        this.spaces();
        if (this.s[this.i] === ",") this.i++;
        else if (this.s[this.i] !== "}") throw new TomlError("inline table");
      }
      this.i++;
      return out;
    }
    const m = /^[^,\]}\r\n#]+/.exec(this.s.slice(this.i, this.i + 1024));
    if (!m || m[0].trim() === "") throw new TomlError("value");
    this.i += m[0].length;
    // A number, boolean or date: not a string, so a list of them is not a path list.
    return { bare: m[0].trim() };
  }
}

/** The pyproject.toml tables an engine reads, first match wins. */
const tablesOf = (engineId: string | undefined) =>
  engineId === "pyright" ? ["tool.pyright"] : ["tool.basedpyright", "tool.pyright"];

/**
 * The pyright lists of a pyproject.toml: for basedpyright the `[tool.basedpyright]` table when it
 * is there, else `[tool.pyright]`; for pyright only `[tool.pyright]`. Undefined when no such
 * table is there, or the file or the lists cannot be read.
 */
export function pyprojectPaths(text: string, engineId?: string): PyPaths | undefined {
  let toml: Toml;
  try {
    toml = new Toml(text).parse();
  } catch (e) {
    if (e instanceof TomlError) return undefined;
    throw e;
  }
  for (const table of tablesOf(engineId)) {
    const prefix = `${table}.`;
    const keys = [...toml.values.keys()].filter((k) => k.startsWith(prefix));
    if (!toml.tables.has(table) && keys.length === 0) continue;
    const cfg: Record<string, unknown> = {};
    for (const k of keys) cfg[k.slice(prefix.length)] = toml.values.get(k);
    return pathsOf(cfg);
  }
  return undefined;
}

/**
 * The pyright config of the server root: `pyrightconfig.json` when it exists, else the
 * pyproject.toml tables. Undefined when there is none or it cannot be read.
 */
export async function readPyPaths(
  runtime: Runtime,
  root: string,
  engineId?: string,
): Promise<PyPaths | undefined> {
  let json: string | undefined;
  try {
    json = await runtime.readFile(join(root, "pyrightconfig.json"));
  } catch {
    json = undefined;
  }
  if (json !== undefined) {
    try {
      const cfg = parseJsonc(json);
      if (cfg === null || typeof cfg !== "object" || Array.isArray(cfg)) return undefined;
      return pathsOf(cfg as Record<string, unknown>);
    } catch {
      return undefined;
    }
  }
  try {
    return pyprojectPaths(await runtime.readFile(join(root, "pyproject.toml")), engineId);
  } catch {
    return undefined;
  }
}

/** A folder whose name starts with a dot: a default exclude of the servers (`**\/.*`). */
const DOT_DIR = /(?:^|\/)\.[^/]*\//;

export interface PyScopeOptions {
  /** Engine that serves the root; `pyright` adds its default excludes only with no `exclude`. */
  engineId?: string | undefined;
  /** Match the config paths without case (macOS, Windows). */
  ignoreCase?: boolean;
}

/**
 * The Python file scope from the root config: a file the server does not load (outside a set
 * `include`, matched by `exclude`, or under a dot folder) is isolated, as the server searches it
 * only while it is open. An empty `include` means the whole root, as in the servers. Dot folders
 * are a default exclude: basedpyright always adds it, pyright only when no `exclude` is set, so
 * they count also with no config. A list with an entry that cannot be read marks no file.
 */
export function pyScopeOf(paths: PyPaths | undefined, opts: PyScopeOptions = {}): FileScopeTest {
  const glob = (e: string) => configGlob("", e, { ignoreCase: opts.ignoreCase === true });
  const include = paths?.include?.length ? paths.include.map(glob) : undefined;
  const exclude = (paths?.exclude ?? []).map(glob);
  const readable = !include?.some((g) => g === undefined) && !exclude.some((g) => g === undefined);
  const dotExcluded = opts.engineId !== "pyright" || exclude.length === 0;
  return (relPath) => {
    if (dotExcluded && DOT_DIR.test(relPath)) return "isolated";
    if (!readable) return undefined;
    const loaded =
      !exclude.some((g) => g?.test(relPath)) &&
      (include === undefined || include.some((g) => g?.test(relPath)));
    return loaded ? undefined : "isolated";
  };
}
