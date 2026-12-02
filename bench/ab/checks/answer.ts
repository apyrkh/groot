// Pure: checks of the final `ANSWER:` block of an agent's reply.

export interface CheckResult {
  pass: boolean;
  reason: string;
}

/** The lines of the last `ANSWER:` block (text after `ANSWER:` on its own line counts too). */
export function answerLines(text: string): string[] | null {
  const lines = text.split("\n");
  let at = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^\W*ANSWER\W*:/i.test(lines[i] ?? "")) at = i;
  }
  if (at < 0) return null;
  const first = (lines[at] ?? "").replace(/^\W*ANSWER\W*:\s*/i, "");
  return [first, ...lines.slice(at + 1)]
    .map((l) => l.trim())
    .filter((l) => /\w/.test(l) && !/^```/.test(l));
}

const isPath = (t: string) => t.includes("/") || /\.(?:ts|tsx|js|py)(?::\d+)*$/.test(t);

/**
 * The name an answer line gives: its first identifier-like token that is not a path or number,
 * lower case, with `this.` and a leading `#` dropped, `Class#method` and `Class.#method` read as
 * `Class.method`.
 */
export function lineName(line: string): string | null {
  const tokens = line.replace(/[`*]/g, " ").match(/[#\w.:/-]+/g) ?? [];
  for (const raw of tokens) {
    const t = raw.replace(/[:.]+$/, "");
    if (t === "" || isPath(t) || /^[\d.:-]+$/.test(t) || /^-+$/.test(t)) continue;
    const name = t
      .replace(/^this\./, "")
      .replace(/\.#/, ".")
      .replace(/(?<=\w)#/, ".")
      .replace(/^#/, "")
      .replace(/\(\)$/, "")
      .replace(/\.java(?::\d+)*$/i, "")
      .toLowerCase();
    if (/^[a-z_][\w.]*$/.test(name)) return name;
  }
  return null;
}

/** `name` names `expected` when equal, or when it is `expected` qualified by more (`a.b` for `b`). */
const names = (name: string, expected: string) =>
  name === expected || name.endsWith(`.${expected}`);

export interface NameSpec {
  /** Names that must all be given (case ignored; `#` and `this.` ignored). */
  required: string[];
  /** Names that may be given or left out. */
  optional?: string[];
  /** A line matching any of these fails the check. */
  forbidden?: RegExp[];
}

/** The answer is exactly the required names (plus optional ones); any extra name fails. */
export function checkNames(text: string, spec: NameSpec): CheckResult {
  const lines = answerLines(text);
  if (!lines || lines.length === 0) return { pass: false, reason: "no ANSWER block" };
  const req = spec.required.map((n) => n.replace(/^#/, "").toLowerCase());
  const opt = (spec.optional ?? []).map((n) => n.replace(/^#/, "").toLowerCase());
  const found = new Set<string>();
  for (const line of lines) {
    const bad = spec.forbidden?.find((re) => re.test(line));
    if (bad) return { pass: false, reason: `forbidden: ${line}` };
    const name = lineName(line);
    if (!name) continue;
    const hit = req.find((r) => names(name, r));
    if (hit) found.add(hit);
    else if (!opt.some((o) => names(name, o)))
      return { pass: false, reason: `extra name: ${name}` };
  }
  const missing = req.filter((r) => !found.has(r));
  if (missing.length > 0) return { pass: false, reason: `missing: ${missing.join(", ")}` };
  return { pass: true, reason: "ok" };
}

/** The first integer of the answer block (after a list marker such as `1.`) equals `expected`. */
export function checkNumber(text: string, expected: number): CheckResult {
  const lines = answerLines(text)?.map((l) => l.replace(/^\s*(?:[-*]|\d+[.)])\s+/, ""));
  const m = lines?.join(" ").match(/\d+/);
  if (!m) return { pass: false, reason: "no number in ANSWER block" };
  const got = Number(m[0]);
  return got === expected
    ? { pass: true, reason: "ok" }
    : { pass: false, reason: `got ${got}, want ${expected}` };
}

/** Every pattern matches the answer block (lower case). */
export function checkMentions(text: string, patterns: RegExp[]): CheckResult {
  const lines = answerLines(text);
  if (!lines || lines.length === 0) return { pass: false, reason: "no ANSWER block" };
  const block = lines.join("\n").replace(/`/g, "").toLowerCase();
  const missing = patterns.filter((p) => !p.test(block));
  return missing.length === 0
    ? { pass: true, reason: "ok" }
    : { pass: false, reason: `missing: ${missing.map(String).join(", ")}` };
}

/**
 * The answer is exactly this set of repo-relative paths. Only file paths (with an extension)
 * count, so prose like "and/or" is ignored; backticks, `./`, `:line` and an absolute prefix that
 * ends in an expected path are ignored too.
 */
export function checkPaths(text: string, expected: string[]): CheckResult {
  const lines = answerLines(text);
  if (!lines || lines.length === 0) return { pass: false, reason: "no ANSWER block" };
  const want = new Set(expected);
  const got = new Set<string>();
  for (const line of lines) {
    const toks = line.replace(/[`*]/g, " ").match(/[\w@./-]*\/[\w@./-]*\.[A-Za-z]\w*/g) ?? [];
    for (const raw of toks) {
      const tok = raw.replace(/^(?:\.\/)+/, "");
      const abs = tok.startsWith("/") ? expected.find((p) => tok.endsWith(`/${p}`)) : undefined;
      got.add(abs ?? tok);
    }
  }
  const missing = [...want].filter((p) => !got.has(p));
  if (missing.length > 0) return { pass: false, reason: `missing: ${missing.join(", ")}` };
  const extra = [...got].filter((p) => !want.has(p));
  if (extra.length > 0) return { pass: false, reason: `extra path: ${extra.join(", ")}` };
  return { pass: true, reason: "ok" };
}
