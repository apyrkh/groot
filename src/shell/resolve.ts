// From a name (and maybe a place) to the one place that a command runs at, or the list of matches.

import { q } from "../core/notes";
import { fromCwd, resolve } from "../core/paths";
import type { ToolResult } from "../core/tool-core";
import type { SymbolTier } from "../providers/types";
import type { DefinitionData } from "../tools/definition";
import type { ClosestNames, SymbolMatch, SymbolSearch } from "../tools/workspace-symbol";
import {
  alsoMembers,
  checkedOnly,
  closestNames,
  cutInFile,
  fileNotFound,
  formatList,
  type ListedMatch,
  noSymbol,
  noSymbolCut,
  noSymbolYet,
  notAtColumn,
  notResolvedInFile,
} from "./format";
import { AMBIGUOUS_EXIT, fail, print, type ShellDeps, type ShellOutput, withNotes } from "./host";

/** Word matches in a file that groot asks the server about, when the file has no declaration. */
export const MAX_WORD_MATCHES = 200;

/** Characters of a name when the language says nothing: letters, digits and `_`. */
const DEFAULT_IDENTIFIER_CHARS = "\\w";

export const lastSegment = (name: string) => name.slice(name.lastIndexOf(".") + 1);

/** True when a symbol entry is exactly `name` (`Class.method` input matches the full name). */
const sameName = (entry: string, name: string) => entry === name || entry.endsWith(`.${name}`);

/** A place to run the command at: a file and a line, and the column when known. */
export interface Target {
  file: string;
  line: number;
  column?: number;
  /** The main checkout's copy of the declaration, left out of the search (see `SymbolSearch.twins`). */
  twin?: string;
  /** "Declaration first": the same-named members that the answer is not for. */
  members?: Candidate[];
  halves?: Halves | undefined;
}

/** The places of a type and a value of one name in one file, when the match is such a pair. */
export type Halves = readonly { line: number; column: number }[];

/** Commands whose server answer covers only the half of such a pair that it is asked at. */
export const PER_HALF = new Set(["refs", "brief", "hover", "impl"]);

/** Commands whose answer has no notes of its own for the files that the name lookup did not read. */
export const LOOKUP_ONLY = new Set(["def", "hover"]);

/** One candidate place of a name, before it is shown as a ready command. */
interface Candidate {
  file: string;
  line: number;
  name: string;
  tier: SymbolTier;
  member: boolean;
  topLevel: boolean;
  halves?: Halves;
}

/** `notes`: files that the search for the name did not read. */
type Resolved = { target: Target; notes?: string[] } | { out: ShellOutput };

export interface Resolver {
  deps: ShellDeps;
  root: string;
  name: string;
  /** True where a later argument may be a name or a place (`def`): the error then says how to write a file. */
  fileHint?: boolean;
  /** True for the read commands that answer for one top-level declaration among members. */
  declarationFirst?: boolean;
  /** True for the commands of `PER_HALF`. */
  perHalf?: boolean;
  /** The note for a root that is only a part of a project. */
  rootNote?: string | undefined;
  /** The ready command for one place (`path:line`). */
  command(place: string): string;
  /** A core call of this command (its root and working directory). */
  run(tool: string, args: Record<string, unknown>): Promise<ToolResult>;
}

function byRank(a: Candidate, b: Candidate): number {
  return a.tier - b.tier || (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line);
}

/** Several candidates: the ranked list of ready commands, exit 2. The order is not a choice. */
function list(r: Resolver, candidates: readonly Candidate[], cut = false): ShellOutput {
  const sorted = [...candidates].sort(byRank);
  /** A line names one half of a pair; the file alone names both, when nothing else is in it. */
  const place = (c: Candidate) => {
    const file = fromCwd(r.deps.cwd, c.file);
    if (!r.perHalf || !c.halves || candidates.filter((o) => o.file === c.file).length > 1)
      return `${file}:${c.line}`;
    return file.includes("/") ? file : `./${file}`;
  };
  const matches: ListedMatch[] = sorted.map((c) => ({
    command: r.command(q(place(c))),
    name: c.name,
    inTest: c.tier === 3,
  }));
  return {
    stdout: formatList({ name: r.name, matches, narrow: r.command("<file>"), cut }),
    stderr: "",
    code: AMBIGUOUS_EXIT,
  };
}

/** One candidate per symbol: overloads, merged declarations, a type and a value of one name. */
function onePerSymbol(entries: readonly SymbolMatch[]): Candidate[] {
  const symbols = new Map<string, SymbolMatch[]>();
  // In the order of the file, so the first declaration of a symbol stands for it.
  for (const e of [...entries].sort((a, b) => (a.line ?? 0) - (b.line ?? 0))) {
    if (e.line === undefined) continue;
    // A declaration that the server could not place is a symbol of its own.
    const key = `${e.name}\0${e.file}\0${e.same?.symbol ?? `line ${e.line}`}`;
    symbols.set(key, [...(symbols.get(key) ?? []), e]);
  }
  return [...symbols.values()].map((all) => {
    const e = all[0] as SymbolMatch;
    const halves = all.flatMap(({ same }, i) =>
      same && all.findIndex((o) => o.same?.half === same.half) === i ? [same] : [],
    );
    return {
      file: e.file,
      line: e.line as number,
      name: e.name,
      tier: e.tier,
      member: e.member,
      topLevel: e.topLevel,
      ...(halves.length > 1 ? { halves } : {}),
    };
  });
}

const targetOf = (c: Candidate): Target => ({ file: c.file, line: c.line, halves: c.halves });

/** The exact-name matches of the workspace search, and whether the search may have dropped some. */
interface Named {
  entries: SymbolMatch[];
  cut: boolean;
  /** See `SymbolSearch.fileNotes`. */
  notes: string[];
  warmingMs?: number | undefined;
  /** The main checkout's copy, by file of the root. */
  twins: Map<string, string>;
}

export async function symbolsNamed(r: Resolver): Promise<Named | ShellOutput> {
  // The tool keeps every exact match of the query outside its own limit; the limit is only for the text.
  const res = await r.run("symbols", {
    query: lastSegment(r.name),
    limit: 1,
    group: true,
  });
  if (res.isError) return print(res);
  const data = res.data as SymbolSearch | undefined;
  return {
    entries: (data?.exact ?? []).filter((e) => sameName(e.name, r.name)),
    cut: data?.exactCut ?? false,
    notes: data?.fileNotes ?? [],
    warmingMs: data?.warmingMs,
    twins: new Map((data?.twins ?? []).map((t) => [t.file, t.copy])),
  };
}

/**
 * "Declaration first": exactly one top-level declaration, and every other candidate a member
 * (`Filters.hiddenIds` beside the function `hiddenIds`). Any other mix stays a list. The
 * declaration must be tier 1 (exported, not in a test): a local in a callback (`const exists`
 * in a `test(…)` body) has no container either, and must not win over the members.
 */
function declarationFirst(candidates: readonly Candidate[]): { at: Target } | undefined {
  const top = candidates.filter((c) => c.topLevel);
  const decl = top[0];
  if (top.length !== 1 || !decl || decl.tier !== 1) return undefined;
  if (candidates.some((c) => !c.topLevel && !c.member)) return undefined;
  const members = candidates.filter((c) => c.member).sort(byRank);
  return { at: { ...targetOf(decl), members } };
}

/** The note after an answer for a declaration with same-named members. */
export function membersNote(r: Resolver, members: readonly Candidate[]): string {
  return alsoMembers(
    members.map((m) => ({
      name: m.name,
      command: r.command(q(`${fromCwd(r.deps.cwd, m.file)}:${m.line}`)),
    })),
    lastSegment(r.name),
  );
}

/** A target found by name, with the main checkout's copy of its file when it was left out. */
export function withTwin(named: Named, t: Target): Target {
  const twin = named.twins.get(t.file);
  return twin === undefined ? t : { ...t, twin };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * 1-based line and column of each whole-word match of `word`, in order, at most `max`; `more`
 * says that the file holds further matches.
 */
function wordMatches(
  text: string,
  word: string,
  chars: string,
  max: number,
): { found: { line: number; column: number }[]; more: boolean } {
  const re = new RegExp(`(?<![${chars}])${escapeRe(word)}(?![${chars}])`, "g");
  const found: { line: number; column: number }[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    for (const m of (lines[i] as string).matchAll(re)) {
      if (found.length >= max) return { found, more: true };
      found.push({ line: i + 1, column: m.index + 1 });
    }
  }
  return { found, more: false };
}

/**
 * A file without a line: the declarations of the name in that file, else its word matches that
 * the server resolves to a definition (a match in a comment or a string resolves to none).
 */
async function resolveInFile(r: Resolver, file: string, typed: string): Promise<Resolved> {
  const named = await symbolsNamed(r);
  if (!("entries" in named)) return { out: named };
  // The server still loads: it cannot tell what a word match is either.
  if (named.warmingMs !== undefined) {
    const declared = onePerSymbol(named.entries.filter((e) => e.file === file));
    if (declared.length > 0) return { out: list(r, declared, true) };
    return { out: fail(noSymbolYet(r.name, lastSegment(r.name), named.warmingMs)) };
  }
  // A cut search may have dropped a declaration of this file: then only the file itself is trusted.
  if (!named.cut) {
    const declared = onePerSymbol(named.entries.filter((e) => e.file === file));
    if (declared.length === 1) {
      return { target: withTwin(named, { ...targetOf(declared[0] as Candidate), file }) };
    }
    const first = r.declarationFirst ? declarationFirst(declared) : undefined;
    if (first) return { target: withTwin(named, { ...first.at, file }) };
    if (declared.length > 1) return { out: list(r, declared) };
  }
  // A word match cannot tell `A.run` from `B.run`: ask for the line instead of choosing.
  if (r.name.includes(".")) {
    if (!named.cut) return { out: fail(notResolvedInFile(r.name, typed)) };
    const declared = onePerSymbol(named.entries.filter((e) => e.file === file));
    return { out: declared.length > 0 ? list(r, declared, true) : fail(cutInFile(r.name, typed)) };
  }

  const symbol = lastSegment(r.name);
  const text = (await r.deps.readText(file)) ?? "";
  const chars = r.deps.identifierChars?.(file) ?? DEFAULT_IDENTIFIER_CHARS;
  const { found: places, more } = wordMatches(text, symbol, chars, MAX_WORD_MATCHES);
  const byDefinition = new Map<string, { at: Target; def: Candidate }>();
  for (const m of places) {
    const res = await r.run("def", {
      file,
      line: m.line,
      column: m.column,
      body: false,
    });
    const first = (res.data as DefinitionData | undefined)?.places[0];
    if (res.isError || first === undefined || first.external) continue;
    const key = `${first.path}:${first.line}`;
    if (!byDefinition.has(key))
      byDefinition.set(key, {
        at: { file, line: m.line, column: m.column },
        def: {
          file: first.path,
          line: first.line,
          name: symbol,
          tier: 2,
          member: false,
          topLevel: false,
        },
      });
  }
  const found = [...byDefinition.values()];
  // Matches left unchecked: never "no use", and never a choice from a part of the file.
  if (found.length === 0)
    return {
      out: fail(
        more ? checkedOnly(symbol, typed, MAX_WORD_MATCHES) : notResolvedInFile(symbol, typed),
      ),
    };
  if (found.length === 1 && !more) return { target: (found[0] as { at: Target }).at };
  return {
    out: list(
      r,
      found.map((f) => f.def),
      more,
    ),
  };
}

/**
 * Finds the place of a name: the given `file:line`, the name in the given file, or the one
 * workspace symbol with that exact name. Several matches give the ranked list, never a choice.
 */
export async function resolveName(r: Resolver, where: string | undefined): Promise<Resolved> {
  if (where !== undefined) {
    const m = PLACE.exec(where);
    const typed = m ? (m[1] as string) : where;
    const abs = resolve(r.deps.cwd, typed);
    if (!(await r.deps.exists(abs))) return { out: fail(fileNotFound(typed)) };
    const file = await r.deps.realpath(abs);
    if (!m) return resolveInFile(r, file, typed);
    const line = Number(m[2]);
    if (m[3] === undefined) return { target: { file, line } };
    // A column: that position, with no search of the line. It must be inside the name.
    const column = Number(m[3]);
    const symbol = lastSegment(r.name);
    const text = ((await r.deps.readText(file)) ?? "").split(/\r\n|\r|\n/)[line - 1];
    if (text !== undefined) {
      const chars = r.deps.identifierChars?.(file) ?? DEFAULT_IDENTIFIER_CHARS;
      const cols = wordMatches(text, symbol, chars, MAX_WORD_MATCHES).found.map((w) => w.column);
      if (!cols.some((c) => column >= c && column <= c + symbol.length))
        return { out: fail(notAtColumn(symbol, q(typed), line, column, cols)) };
    }
    return { target: { file, line, column } };
  }
  const named = await symbolsNamed(r);
  if (!("entries" in named)) return { out: named };
  const candidates = onePerSymbol(named.entries);
  const { notes } = named;
  if (candidates.length === 0) {
    const none = (error: string) => ({
      out: fail([error, ...notes, ...(r.rootNote ? [r.rootNote] : [])].join("\n")),
    });
    if (named.warmingMs !== undefined)
      return none(noSymbolYet(r.name, lastSegment(r.name), named.warmingMs));
    if (named.cut) return none(noSymbolCut(r.name, lastSegment(r.name)));
    // The name may be a file of this folder that the argument rule read as a name.
    const here = resolve(r.deps.cwd, r.name);
    const isFile =
      r.fileHint === true &&
      !r.name.includes("/") &&
      (await (r.deps.isFile ? r.deps.isFile(here) : r.deps.exists(here)));
    const near = isFile
      ? undefined
      : await r.run("symbols", { query: lastSegment(r.name), closest: true });
    // A failed look for other names leaves the plain error.
    const { closest = [] } = (near?.isError ? {} : (near?.data ?? {})) as Partial<ClosestNames>;
    if (closest.length > 0) return none(closestNames(r.name, closest));
    return none(noSymbol(r.name, lastSegment(r.name), isFile ? q(r.name) : undefined));
  }
  // A cut list is never a complete answer: it is listed, so no command (a rename too) runs from it.
  if (named.cut) return { out: withNotes(list(r, candidates, true), notes) };
  if (candidates.length === 1) {
    return { target: withTwin(named, targetOf(candidates[0] as Candidate)), notes };
  }
  const first = r.declarationFirst ? declarationFirst(candidates) : undefined;
  if (first) return { target: withTwin(named, first.at), notes };
  return { out: withNotes(list(r, candidates), notes) };
}

/** A place: `<file>:<line>` or `<file>:<line>:<col>`. */
export const PLACE = /^(.*?):(\d+)(?::(\d+))?$/;
