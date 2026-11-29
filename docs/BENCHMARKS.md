# Benchmarks

## Tokens

Question: how many tokens does an agent spend on one navigation task with groot, compared with `grep + read`?

| #   | Task                                   | Repo     | groot | Baseline | Baseline / groot |
| --- | -------------------------------------- | -------- | ----- | -------- | ---------------- |
| 1   | definition (call site)                 | single   | 42    | 95       | 2.26x            |
| 2   | type / hover                           | single   | 33    | 154      | 4.67x            |
| 3   | references, cross-package              | monorepo | 166   | 160      | 0.96x            |
| 4   | diagnostics after an edit              | single   | 63    | 34       | 0.54x            |
| 5   | rename across 3 packages               | monorepo | 109   | 487      | 4.47x            |
| 6   | definition (call site)                 | hono     | 43    | 211      | 4.91x            |
| 7   | type / hover of an imported function   | hono     | 43    | 682      | 15.86x           |
| 8   | references, class (69 refs, 3 pages)   | hono     | 1547  | 2052     | 1.33x            |
| 9   | references, name shared by 2 functions | hono     | 665   | 1161     | 1.75x            |
| 10  | diagnostics after an edit              | hono     | 257   | 273      | 1.06x            |

Total over the 10 tasks: groot 2968 tokens, baseline 5309 tokens (1.8x fewer). groot also costs a one-time tool schema of 948 tokens per session. With it, the 10 tasks cost 3916 tokens (1.36x fewer). The schema pays off after a few tasks, not on one.

Method:

- 10 fixed tasks, run by `bun bench/tokens.ts`. Raw output of every call, the schema size and the totals are in `bench/results/tokens.json`.
- Tasks 1-5 run on the test fixtures (a single package and a monorepo). Tasks 6-10 run on `honojs/hono` at a pinned commit (see `spikes/README.md`). The script checks the commit.
- Count = the call text plus the output text, for every step, on both sides. For groot, the call text is the tool name and its JSON arguments.
- The tokenizer is `gpt-tokenizer` (o200k_base). It is a proxy: Claude's tokenizer is different, so the absolute numbers are not Claude tokens. Use the ratios.
- The baseline is a scripted, careful agent that gets the same answer as groot with as little reading as it can:
  - definition: `rg -n -w <name>`. The hit line already shows the declaration, which is all groot returns.
  - type: `rg`, then a read of the declaration (the whole file when it has 200 lines or fewer, else 30 lines from the doc comment).
  - references: `rg` only. Its hit lines match groot's lines with snippets. groot pages through all results (`offset`), and every page is counted.
  - diagnostics: `tsc --noEmit` for the project.
  - rename: `rg`, a read of every file (an edit tool needs it), and one `replace_all` edit per file.
- Not counted: the edit that causes the diagnostics, model reasoning, and the tool schema (reported above, once per session).

Caveats:

- groot loses or ties when `rg` already gives the answer: references of a unique name in a small project (task 3), and diagnostics when `tsc` prints one short error (task 4). References with many hits (task 8) win only a little: each groot page repeats the header.
- groot wins most on types in big files (task 7) and on rename (task 5).
- In task 9 the baseline also lists a second, unrelated `mergePath` and is wrong. groot returns only the right symbol. A real agent would read more to tell them apart; the script does not.
- Small fixtures understate the gain. The baseline cost grows with file size; groot's output does not.
- The baseline is optimistic for grep. A real agent often reads whole files and more files than the script does.

## Latency

Warm p50 per tool is 1-2 ms on the fixtures, and at most 32 ms on hono (references and rename dry run), on Node 24. Raw numbers: `bench/results/latency.json` (`bun bench/latency.ts`). The first call in a project is cold: expect about 1.5 s on hono and up to 8 s on a large monorepo. The tool says "server warming up" and asks you to retry when it takes longer than 15 s.

## Install smoke test

`bash bench/smoke-install.sh` packs the tarball and starts it with `npx` and `bunx` on empty caches.

## Rename safety

Rename checks every file again right before writing. If a file changed meanwhile, nothing is written. A failed write is rolled back. BOM, line endings and file mode are kept.

## Known limits (full list)

- TypeScript and JavaScript only (`.ts`, `.tsx`, `.js`, `.jsx`, `.mts`, `.cts`, `.mjs`, `.cjs`).
- Windows is not a v0.1 target. Paths are POSIX, and CI runs on Linux.
- The `vtsls` engine can crash on some outside edits of an open file (a vtsls bug in full-text `didChange`). groot restarts it and asks you to retry. The default engine is not affected.
- Rename through a barrel file: a named re-export such as `export { plus as add }` keeps the old public name for users of the barrel. The output names the place, so the agent can rename there next.
- A same-size edit that keeps an old modification time (`cp -p`, `rsync -t`, `touch -r`) is not seen for open files that are not the target of the call. It is seen when the file becomes a target.
- Diagnostics after an edit made outside groot may lag by about 100 ms for files groot never opened. groot waits and checks again when it sees a recent change.
- Rename refuses resource operations (file renames) and edits outside the workspace, under `.git`, or in ignored folders (`node_modules`, `dist`, `build`, `coverage`).
- After an outside edit to a file groot never opened, groot checks the shown result lines against the disk and asks again. Not caught: references on other pages, and a shift that still lands on a whole identifier.
- The text scan that opens dependent projects (before references and rename) stops at 50 000 files and skips files over 1 MB.
- `vtsls` is not bundled. Install it yourself to use `GROOT_TS_ENGINE=vtsls`.
- A workspace TypeScript without `tsserver.js` makes the server fall back to the bundled TypeScript 6. TypeScript 7 is not an engine yet.
