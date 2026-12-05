import { clip, forSymbol, headOf, joinLines } from "./shared";

export const HOVER_MAX_CHARS = 1500;
/** Most members of an interface listed after a hover; real props interfaces have far fewer. */
export const HOVER_MAX_MEMBERS = 30;
/** Widest member line, in characters of the declaration. */
export const MEMBER_MAX_CHARS = 120;
/** Widest head (`extends A, B`) on the member count line. */
const HEAD_MAX_CHARS = 100;

/** The members of the interface that is the type of the hovered name. */
export interface HoverMembers {
  /** The interface's name (the type of a value may not say it), its file as shown to the agent, and the 1-based line of its name. */
  name: string;
  /** The declaration text between the name and the body (`extends A, B`), when there is one. */
  head?: string;
  file: string;
  line: number;
  /** `text` is the member's declaration; `multiline` when it goes on past `text`. */
  members: readonly { line: number; text: string; multiline: boolean }[];
}

export interface HoverInput {
  symbol: string;
  at: { line: number; column: number };
  /** Hover text with markdown still in it ("" when the server had none). */
  text: string;
  members?: HoverMembers;
  /** Name of the server of `text`; printed only when another server gave a text too. */
  server?: string;
  /** Hover texts of extra servers, after `text`. */
  others?: readonly { server: string; text: string }[];
  notes?: readonly string[];
}

/** Drops code-fence lines and blank lines, keeps the content. */
export function stripMarkdownFences(text: string): string {
  const lines = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((l) => l.trim() !== "" && !/^\s*(```|~~~)/.test(l));
  return lines.join("\n").trim();
}

function cut(text: string): string {
  if (text.length <= HOVER_MAX_CHARS) return text;
  const head = headOf(text, HOVER_MAX_CHARS);
  const nl = head.lastIndexOf("\n");
  const kept = nl > HOVER_MAX_CHARS * 0.6 ? head.slice(0, nl) : head;
  return `${kept.trimEnd()}\n(… ${text.length - kept.trimEnd().length} more chars cut)`;
}

export function formatHover(input: HoverInput): string {
  const texts = [
    { server: input.server ?? "", text: input.text, own: true },
    ...(input.others ?? []).map((o) => ({ ...o, own: false })),
  ]
    .map((t) => ({ ...t, body: stripMarkdownFences(t.text) }))
    .filter((t) => t.body !== "");
  const out: string[] = [];
  if (texts.length === 0)
    out.push(`no hover info ${forSymbol(input.symbol)}at ${input.at.line}:${input.at.column}`);
  for (const t of texts) {
    // A label only when several servers gave a text: one text reads as it always did.
    if (texts.length > 1) out.push(`[${t.server}]`);
    out.push(cut(t.body));
    if (t.own && input.members) out.push(...memberLines(input.members));
  }
  out.push(...(input.notes ?? []));
  return joinLines(out);
}

function memberLines(m: HoverMembers): string[] {
  const n = m.members.length;
  // With a head (`extends A, B`) the list is not all: "own" members, and the head says where
  // the others come from.
  const head = m.head ? clip(m.head, HEAD_MAX_CHARS) : "";
  const of = head
    ? `own member${n === 1 ? "" : "s"} of ${m.name}${head.startsWith("<") ? "" : " "}${head}`
    : `member${n === 1 ? "" : "s"} of ${m.name}`;
  const out = [`${n} ${of}, ${m.file}:${m.line}`];
  let last = 0;
  for (const x of m.members.slice(0, HOVER_MAX_MEMBERS)) {
    // Members on one line (`{ x: number; y: number }`): the line once.
    if (x.line === last) continue;
    last = x.line;
    // Lines joined as written: `f(\n  a: T,\n): void` reads `f(a: T): void`.
    const flat = x.text
      .trim()
      .replace(/\s+/g, " ")
      .replace(/([([]) /g, "$1")
      .replace(/,? ([)\]])/g, "$1");
    const text = flat.length > MEMBER_MAX_CHARS ? `${flat.slice(0, MEMBER_MAX_CHARS - 1)}…` : flat;
    out.push(`  ${x.line}  ${text}${x.multiline ? " …" : ""}`);
  }
  const next = m.members[HOVER_MAX_MEMBERS];
  const more = n - HOVER_MAX_MEMBERS;
  if (next) out.push(`… ${more} more member${more === 1 ? "" : "s"}, from line ${next.line}`);
  return out;
}
