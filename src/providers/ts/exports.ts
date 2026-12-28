import type { ExportStatement, OutlineExports, SourceRange } from "../types";
import { lineStarts, placesOf } from "./places";
import { closeOf, skipSpace, withoutComments } from "./scan";

/**
 * Where an export statement may start: `export` at the start of a line, or after a statement, a
 * comment or a decorator, and then something that can follow it. The server's ranges decide.
 */
const EXPORT_PLACE =
  /(?<=(?:^|[;})]|\*\/|@[\w$.]+)[ \t]*)export(?![\p{L}\p{N}_$])(?=\s*[\p{L}_$*{=/@])/gmu;

/** A word or a decorator's name that stands before what is declared. */
const MODIFIER =
  /(?:(?:export|default|declare|abstract|async|const)(?![\p{L}\p{N}_$])|@[\p{L}\p{N}_$.]*)/uy;

/** True for a text of only modifiers, decorators and comments. */
function onlyModifiers(text: string): boolean {
  let i = skipSpace(text, 0);
  while (i < text.length) {
    MODIFIER.lastIndex = i;
    const word = MODIFIER.exec(text)?.[0];
    if (!word) return false;
    i = skipSpace(text, i + word.length);
    // The arguments of a decorator.
    if (word.startsWith("@") && text[i] === "(") {
      const end = closeOf(text, i, false);
      if (end < 0) return false;
      i = skipSpace(text, end);
    }
  }
  return true;
}

/** Forms of `export …` that declare no name right after it. */
const NOT_DECLARED = /^(?:(?:default|type|as|import)(?![\p{L}\p{N}_$])|[{*=])/u;
const LIST_OR_STAR = /^(?:type\s*)?([{*])/;
/** After `export default`: a declaration with a name. */
const NAMED_DEFAULT =
  /^(?:(?:abstract|async)\s+)*(?:(?:class|interface)\s+(?!(?:extends|implements)\b)|function\s*\*?\s*)[\p{L}_$]/u;
const NAME = String.raw`[\p{L}_$][\p{L}\p{N}_$]*`;
const ONLY_NAME = new RegExp(`^${NAME}$`, "u");
const LIST_ITEM = new RegExp(
  String.raw`^\s*(?:type\s+)?(${NAME})(?:\s+as\s+(${NAME}|"[^"]*"|'[^']*'))?\s*$`,
  "u",
);
/** First and last character of what an export of the file cannot be in: a tag, a module's body. */
const AROUND = new Set(["<>", "{}"]);
/** A CommonJS export: `module.exports =`, `exports.x =`. */
const COMMONJS_EXPORT = /^\s*(?:module\.exports\b|exports\s*[.[])/;

/** The first line of a statement's text, without its `;`. */
const firstLine = (text: string) => (text.split("\n")[0] as string).replace(/\s*;?\s*$/, "");

/** The text of the lines, and the offset in it of a place. */
function source(lines: readonly string[]) {
  const starts = lineStarts(lines);
  const text = lines.join("\n");
  return {
    text,
    /** Where the code starts, after comments. */
    first: skipSpace(text, 0),
    offset: (p: SourceRange["start"]) => (starts[p.line] ?? 0) + p.character,
  };
}

/**
 * End of the export statement whose `export` is at a place, from the server's ranges around it;
 * undefined when no statement starts there. The smallest range starts at `export` (in a string,
 * a comment or a template string it starts before), and the statement is the smallest one with
 * more than modifiers: the first statement of a file starts where the whole file does.
 */
function statementEnd(
  { text, first, offset }: ReturnType<typeof source>,
  { at, ranges = [] }: ExportStatement,
): SourceRange["end"] | undefined {
  const from = offset(at);
  if (!ranges[0] || offset(ranges[0].start) !== from) return undefined;
  // JSX text starts at its first word: a tag is around it. An export in `declare module "x" {`
  // or a namespace is no export of the file. Before both stands other code; a file that starts
  // with a block and ends with `}` looks the same.
  const around = (r: SourceRange) =>
    offset(r.start) > first && AROUND.has(`${text[offset(r.start)]}${text[offset(r.end) - 1]}`);
  if (ranges.some(around)) return undefined;
  return ranges.find((r) => !onlyModifiers(text.slice(from, offset(r.end))))?.end;
}

type ListName = Omit<OutlineExports["named"][number], "line">;
/** The names of an `export { … }` list, on one line and without comments. */
function listNames(text: string): ListName[] {
  const items = text.slice(text.indexOf("{") + 1, text.lastIndexOf("}")).split(",");
  return items.flatMap((item): ListName[] => {
    const m = LIST_ITEM.exec(item);
    if (!m) return [];
    const name = m[1] as string;
    if (m[2] === "default") return [{ name, isDefault: true }];
    return [m[2] ? { name, alias: m[2] } : { name }];
  });
}

/**
 * Export data of a TS/JS file from its export statements: declarations with `export`, `export
 * { … }` lists, `export default <name>`, other default exports, `export =`, and re-exports
 * (`export *`, `export { … } from`). CommonJS exports are not read; a file that has only those
 * says so.
 */
function readExports(lines: readonly string[], places: readonly ExportStatement[]): OutlineExports {
  const src = source(lines);
  const declared: OutlineExports["declared"][number][] = [];
  const named: OutlineExports["named"][number][] = [];
  const reexports: OutlineExports["reexports"][number][] = [];
  const statements: SourceRange[] = [];
  for (const place of places) {
    const end = statementEnd(src, place);
    if (!end) continue;
    const range = { start: place.at, end };
    const { line } = place.at;
    const all = src.text.slice(src.offset(range.start), src.offset(end));
    const rest = all.slice(skipSpace(all, "export".length));
    if (!NOT_DECLARED.test(rest)) {
      declared.push({ range, isDefault: false });
      continue;
    }
    const code = withoutComments(rest)
      .replace(/\s*;?\s*$/, "")
      .trimStart();
    const kind = LIST_OR_STAR.exec(code)?.[1];
    if (kind) {
      statements.push(range);
      const text = code
        .replace(/\s+/g, " ")
        .replace(/\{\s*/, "{ ")
        .replace(/\s*,?\s*\}/, " }");
      if (kind === "*" || /\}\s*from\b/.test(text)) {
        reexports.push({ line, endLine: end.line, text });
        continue;
      }
      named.push(...listNames(text).map((n) => ({ ...n, line })));
    } else if (/^default\b/.test(code)) {
      const value = code.slice("default".length).trimStart();
      if (NAMED_DEFAULT.test(value)) declared.push({ range, isDefault: true });
      else if (ONLY_NAME.test(value)) {
        named.push({ name: value, isDefault: true, line });
        statements.push(range);
      }
      // The servers name such a symbol `default`, when they list one at all.
      else
        named.push({ name: "default", isDefault: true, line, text: `default ${firstLine(value)}` });
    } else if (code.startsWith("=")) named.push({ name: "export=", line, text: firstLine(code) });
    else if (/^(?:import|as\s+namespace)\s/.test(code))
      // The servers list no symbol for these.
      named.push({ name: "import", line, text: firstLine(code) });
    else if (code.startsWith("type")) declared.push({ range, isDefault: false });
  }
  const none = declared.length + named.length + reexports.length === 0;
  return {
    declared,
    named,
    reexports,
    statements,
    ...(none && lines.some((l) => COMMONJS_EXPORT.test(l))
      ? { unread: "CommonJS exports are not read" }
      : {}),
  };
}

export const tsOutlineExports = {
  find: (lines: readonly string[]) => placesOf(lines, EXPORT_PLACE),
  read: readExports,
};
