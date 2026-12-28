# Design

## Context

See proposal.md for the why. The five scanners: `skipQuoted`/`closeOf` and `codeLineStarts` and `tsInterfaceHead` in `outline.ts`, `tsSignatureLines` in `signature.ts`, `enclosingBrace` in `implementations.ts`. Two of them start at the top of the file, so one wrong character breaks everything below it. The others start at a known place in code and read a few lines.

`test-calls.ts` already uses the better way: find a candidate in the text, then take its exact range from `textDocument/selectionRange`.

## Goals / Non-Goals

**Goals:** the cases of D12 item 3 about reading one file (regex literals, comments, JSX text) give the right answer on both engines.

**Non-Goals:** test calls and their names (D12 item 4); a general TypeScript parser in groot; the line rules that worked so far (labels, hooks, import lines).

## Probes

macOS, Node 24.18, `tsgo` 7.1.2 and `typescript-language-server` ("ts-ls").

**Today**, a file with 11 export statements, a regex with a backtick, JSX text with an apostrophe, a comment in a list: `--exports` shows 5 entries on both engines and gives no sign that some are missing. `def parse --no-body` prints the whole function for `parse(re = /[(]/, n = 1)`.

**Server ranges against the TypeScript parser.** 412 files (this repo, `@types/node`, `bun-types` and others), 1,894 export statements by the TypeScript 6 parser, 1,947 candidates by text:

| | tsgo | ts-ls |
|---|---|---|
| right start and end | 1,894 | 1,894 |
| missing | 0 | 0 |
| wrong extra | 0 | 0 |
| mean time per file | 2-3 ms | 5 ms |

In a later run, on a busy machine, the times were 7-9 times higher, with the same results.

The two engines give slightly different chains. For `export { a }` and `export default a;` tsgo has no range for the word `export` alone, and ts-ls has one more for `export default`. The rule that gave the numbers above:

- candidate: `export` at the start of a line or after `;` or `}`, followed by a name, `{`, `*` or `=`;
- the smallest range must be the word `export`, except for a list, `*`, `=` and `default`;
- the statement is the smallest range from there that holds more than modifier words.

The 412 files had no decorator, and the build changed the rule for more forms:

- a candidate may also stand after `)`, a comment or a decorator (`@Tag() export class A {}`), and have a comment or a decorator after it;
- the smallest range must start at `export` (in a string, a template or a comment it starts earlier), and no range around it may be a tag (`<…>`: JSX text starts at its first word) or a block (`{…}`: the body of `declare module "x"`);
- the statement ends where the smallest range ends that holds, from `export` on, more than modifiers, decorators and comments. With a decorator before `export` that range starts earlier: `@Component({…})` and then `export class` is the usual form in Angular.

A first version took the largest range. It failed for the first statement of a file, where the whole file starts at the same place.

**Object literal around a member.** The first range that starts at `{`, unless a class, a decorator or a local declaration comes before it. For `return { area() {…} }` and `const x: Shape = { area: … }` both engines give the range of the `{…}` right above the member; for a class member the next range is the class.

**A parser in groot instead:**

| | start | parse of a 1,100-line file | package |
|---|---|---|---|
| `typescript` 6 (already a dependency, 26 MB) | 98-124 ms | 21-33 ms | +0 |
| `web-tree-sitter` with the TSX grammar (MIT) | 5-7 ms | 13 ms | +1.4 MB, and +1.4 MB for `.ts`, where `<T>x` is a cast |
| server ranges | 0 | 2-5 ms | +0 |

A whole `outline` on tsgo takes about 80 ms, so the TypeScript parser would more than double it, and use about 90 MB more memory.

## Decisions

1. **Whole-file questions go to the server** (where does a statement start and end, which literal is around this place). It has a real parser, both engines agree, and nothing is added to the package. `codeLineStarts` and `enclosingBrace` are deleted.
2. **Questions about a few lines from a known place stay in groot**, with one shared scanner in place of three: the end of a parameter list, the `=>` of a function value, the head of an interface. JSX text cannot stand there.
3. **Regex or division** is decided by the token before the `/`: after a name, a number, `)`, `]`, `}`, `++` or `--` it divides, after anything else (`=`, `(`, `,`, `=>`, `return`) it starts a regex. This is wrong for `if (x) /re/`, which cannot stand in the places of decision 2.
4. **The text of an export statement is read inside its exact range**, with comments removed first. So a list, a default expression and the end of a re-export need no search for `}` or `from` over the next 50 lines.
5. **No answer from the server is a note** (also a timeout: the symbols are already there), as for test calls: `(exports may be missing, see lines …: the language server gave no ranges for them)`.
6. **One helper for the range request**, taken out of `test-calls.ts`: places in, for each place its ranges out, the smallest first, or nothing. `outline` sends one request for test calls and exports together. Item 4 will use it for all test calls.
7. **Export data has ranges, not lines.** With two statements on one line, a line number would mark the wrong symbol, and in a bundle on one line it would hide all of them. Nodes of the outline get the column of their name for this.

## Decisions without the user

- No parser in groot for TypeScript, although one is already installed: the start time is too high for a one-shot command.
- `export` in the middle of a line counts only after `;`, `}`, `)`, a comment or a decorator.
- `export = x`, `export import a = b` and `export as namespace X` are entries. Before, the first was `var export=` or `const export=` and the others were missing.
- An export in the body of `declare module "x"` is no longer an entry of the file: it said that `env.d.ts` exports something.
- The members of a type literal in an interface's head are left out where outline nodes are built, so `outline`, `at` and `hover` agree. Before, only `hover` did it, by line.

## Risks / Trade-offs

- [A file for a newer syntax than the engine knows] → its ranges can be wrong. Seen once: `declare module "*" with { … }` (TypeScript 7.1) on ts-ls.
- [One more request per outlined file] → 2-5 ms, only when the text has a candidate.
- [`vtsls` is not probed] → it uses the same TypeScript server as ts-ls; without ranges the note of decision 5 appears.
- [The shared scanner meets a form it does not know] → the damage ends with this one declaration, no longer with the file.

## Order

After `honest-answers-2` and before `test-all-forms`. It shares no code with `safe-writes`. With `honest-answers-2` it shares only the list of hooks in `providers/types.ts` and `definition.ts` (the hook for nameless literals gets the range), so it can be built at the same time in its own worktree and rebased.
