# Benchmarks

## Tokens

Question: how many tokens does an agent spend on one navigation task with groot, compared with `grep + read`?

| #   | Task                                   | Repo     | groot | Baseline | Baseline / groot |
| --- | -------------------------------------- | -------- | ----- | -------- | ---------------- |
| 1   | definition (call site)                 | single   | 42    | 95       | 2.26x            |
| 2   | type / hover                           | single   | 33    | 154      | 4.67x            |
| 3   | references, cross-package              | monorepo | 166   | 160      | 0.96x            |
| 4   | diagnostics after an edit              | single   | 61    | 34       | 0.56x            |
| 5   | rename across 3 packages               | monorepo | 109   | 487      | 4.47x            |
| 6   | definition (call site)                 | hono     | 43    | 211      | 4.91x            |
| 7   | type / hover of an imported function   | hono     | 43    | 682      | 15.86x           |
| 8   | references, class (69 refs, 3 pages)   | hono     | 637   | 2052     | 3.22x            |
| 9   | references, name shared by 2 functions | hono     | 166   | 1161     | 6.99x            |
| 10  | diagnostics after an edit              | hono     | 257   | 273      | 1.06x            |
| 11  | diagnostics, noisier small project (21 old errors, 9 clean files) | single+ | 613 | 634 | 1.03x |
| 12  | outline of a 564-line file vs Read of the whole file | hono | 313 | 6238 | 19.93x |
| 13  | outline of a 798-line file vs Read of the whole file | hono | 715 | 8412 | 11.77x |
| 14  | symbol_brief of `compose` vs definition + hover + references | hono | 137 | 386 | 2.82x |
| 15  | symbol_brief of class `HTTPException` vs definition + hover + references | hono | 122 | 509 | 4.17x |
| 16  | find class `HTTPException` by name, no file known (`lsp_workspace_symbol` vs one declaration `rg`) | hono | 87 | 45 | 0.52x |
| 17  | find function `mergePath` by name, no file known (same) | hono | 73 | 74 | 1.01x |
| 18  | definition of `augment_usage_errors` from a call site | click | 42 | 60 | 1.43x |
| 19  | type and docs of `augment_usage_errors` at a call site | click | 66 | 385 | 5.83x |
| 20  | references, class `ClickException` (9 refs) | click | 181 | 158 | 0.87x |
| 21  | references, class `Context` (3 pages) | click | 995 | 4164 | 4.18x |
| 22  | outline of a 534-line file (`parser.py`) vs Read of the whole file | click | 412 | 6100 | 14.81x |
| 23  | outline of a 1409-line file (`types.py`) vs Read of the whole file | click | 1534 | 15927 | 10.38x |
| 24  | symbol_brief of class `ClickException` vs definition + hover + references | click | 69 | 265 | 3.84x |
| 25  | find class `BadParameter` by name, no file known (`lsp_workspace_symbol` vs one declaration `rg`) | click | 23 | 32 | 1.39x |
| 26  | rename across 3 files (Python fixture) | python | 83 | 457 | 5.51x |

Total over tasks 1-11: groot 2170 tokens, baseline 5943 tokens (2.7x fewer). With the two `outline` tasks (12-13), which compare with a whole-file Read and so weigh a lot: groot 3198, baseline 20593 (6.4x fewer). With the two `symbol_brief` tasks (14-15), which compare with three groot calls: groot 3457, baseline 21488 (6.2x fewer). With the two `lsp_workspace_symbol` tasks (16-17), which are about a tie: groot 3617, baseline 21607 (6.0x fewer). groot also costs a one-time tool schema of 1116 tokens (nine tools; budget 1800, checked by a test and by the benchmark) per session. With it, tasks 1-11 cost 3286 tokens against 5943 (1.81x fewer), all 17 tasks cost 4733 (4.6x fewer), and all 26 tasks cost 8138 against 49155 (6.0x fewer). The `release-v0-2` change trimmed the schema from 1236 tokens by shortening argument and tool descriptions only (no task or baseline changed; `file` still says workspace-relative, `symbol` still says ±3 lines), which moved the tasks 1-11 ratio from 1.74x to 1.81x. The schema pays off after a few tasks, not on one.

Like for like (the reference tasks 3, 8, 9, 20 and 21 counted with snippets on, as in v0.1, so that positions instead of lines do not inflate the ratio): all 26 tasks cost 11852 tokens with the schema (4.1x fewer). The narrow tasks 1-11 slice costs 4695 with the schema (1.27x) and 3579 without it (1.66x; v0.1 did not count the schema). Only outputs are counted extra, because v0.1 calls had no `snippets` argument; tasks 8 and 9 then match their v0.1 sizes (1547 and 665), and tasks 3 and 20 (10 refs or fewer) add nothing. `bun bench/tokens.ts` prints these numbers (`summary` in `bench/results/tokens.json`).

Python tasks (18-26, `python-provider`; basedpyright 1.40.2, `pallets/click` at a pinned commit, and the Python fixture for the rename): groot 3405 tokens, baseline 27548 (8.1x fewer, no schema; the schema is the same 1116 tokens, because a provider adds no tool). Without the two `outline` tasks and the rename task (22, 23, 26), the six lookups cost 1376 against 5064 (3.7x). The tasks 1-17 numbers did not change (3617 against 21607), so the tasks 1-11 ratio is the 1.81x above. Task 20 loses to `rg` for the same reason as task 3: the name is unique and short.

v0.1 for comparison: tasks 1-10 cost 2968 tokens against 5309 (1.8x), with a 948-token schema. The `token-tweaks` change moved task 8 from 1547 to 637 and task 9 from 665 to 166 (compact references), and task 4 from 63 to 61.

Method:

- 26 fixed tasks, run by `bun bench/tokens.ts`. Raw output of every call, the schema size and the totals are in `bench/results/tokens.json`.
- Tasks 1-5 and 11 run on the test fixtures (a single package, a monorepo, and a copy of the single package with extra files). Tasks 6-10 and 12-17 run on `honojs/hono` at a pinned commit (see `spikes/README.md`). Tasks 18-25 run on `pallets/click` at a pinned commit, task 26 on the Python fixture. The script checks the commits, and starts the Python server from `GROOT_PY_SERVER_PATH` (default: the repo's `basedpyright` dev dependency). Click is read as source and not installed. The script checks each clone only when it exists, so a missing clone skips its tasks.
- Count = the call text plus the output text, for every step, on both sides. For groot, the call text is the tool name and its JSON arguments.
- The tokenizer is `gpt-tokenizer` (o200k_base). It is a proxy: Claude's tokenizer is different, so the absolute numbers are not Claude tokens. Use the ratios.
- The baseline is a scripted, careful agent that gets the same answer as groot with as little reading as it can:
  - definition: `rg -n -w <name>`. The hit line already shows the declaration, which is all groot returns.
  - type: `rg`, then a read of the declaration (the whole file when it has 200 lines or fewer, else 30 lines from the doc comment).
  - references: `rg` only. groot pages through all results (`offset`), and every page is counted. With snippets on, groot gives the same lines as `rg`. With auto snippets off (more than 10 refs in total), groot gives only positions, and `rg` gives the source lines too, so the ratio there is not like for like.
  - diagnostics: `tsc --noEmit` for the project. Its call text is counted as plain text, as before.
  - outline: a Read of the whole file (numbered lines), which is what an agent does to learn what a file holds.
  - symbol_brief: not `rg`. The baseline is what an agent does without it: `lsp_definition`, `lsp_hover` and the first page of `lsp_references` (30 refs, with the count), all at the same position. Both sides use groot output, so the ratio shows the gain of one call over three, not of groot over `rg`.
  - lsp_workspace_symbol: one `rg` for the declaration, `(class|interface|type|enum|function|const|let|var|namespace) <name>`. This is a strong but fair baseline: the script already knows the name is a declaration and which keywords start one. Its output line already shows the kind and the location, so no Read is needed after it, and the same `rg` over the whole repo (no `src` given) returns the same lines on hono. It does not cover `export { x as y }`, class members, or a symbol that is declared in a way the regex lacks.
  - rename: `rg`, a read of every file (an edit tool needs it), and one `replace_all` edit per file.
- Not counted: the edit that causes the diagnostics, model reasoning, and the tool schema (reported above, once per session).

Caveats:

- groot loses or ties when `rg` already gives the answer: references of a unique name in a small project (task 3), and diagnostics when `tsc` prints one short error (task 4).
- Task 4 stays below 1.0x by design. `tsc` prints one line and has a very short call. groot's call must name every file, and its answer has a header line. This is no worse than v0.1 (0.54x). groot does not try to beat `rg` and `tsc` on tiny repos; it targets medium and large repos (see "Target" in `docs/project-context.md`).
- Task 11 was sized to show the break-even. It is a copy of the single fixture with 3 old files (7 type errors each) and 7 extra clean files, and the call names all 13 files. groot wins there only because each error line is shorter than a `tsc` line (no repeated path, no `error` word), about 6 tokens per error. The clean files do not help groot: `tsc` prints nothing for them, but groot's call must name them. The `clean:` line only keeps their cost to one line. Estimated from the recorded output, by dropping old error lines on both sides: 6 old errors give about 0.75x, 12 about 0.92x, and groot breaks even at about 18. With fewer old errors, `tsc` is cheaper on a small project.
- Task 11 has errors only, so it does not test the warning cap (10 warnings per file, then `+N more warnings`). The TS fixtures give hints, not warnings, and `tsc` prints neither, so there is no baseline to compare. Formatter goldens lock the cap (`fmt-diag-warnings`, `fmt-diag-warnings-all`).
- Tasks 8 and 9 are not like for like. With more than 10 refs, auto snippets are off: groot returns only positions, while `rg` also returns the source lines. Part of the gain (task 8 from 1.33x to 3.22x, task 9 from 1.75x to 6.99x) comes from returning less text. With the v0.1 form for these two tasks (snippets on, the same lines as `rg`), the 11-task total would be 3579 against 5943 tokens (1.66x), not 2.7x. Each page still repeats the header.
- `lsp_workspace_symbol` is not a token saver against a declaration `rg` (0.52x and 1.01x): it also returns the fuzzy matches (`HTTPExceptionOptions`, `throwHTTPException`) and, on a repo with many projects, a note that some are not loaded yet. Its value is that it needs no regex, no guess of the declaration keyword and no list of source dirs, and that it works for class members and re-exported names. The first call on a cold server also loads one file per project (hono: about 3.7 s for 16 projects); later calls take 10-20 ms.
- groot wins most on types in big files (task 7), on `outline` of big files (tasks 12-13), and on rename (task 5).
- `symbol_brief` gives a count and at most 5 callers or users, not the full list; for all uses the agent still calls `lsp_references`. It is not for tiny files either: three short calls cost about the same. On ts-ls, callers by call hierarchy show up only when every use lies in the declaring project (tsserver does not see other projects, and hono's test files count as another project), so tasks 14-15 print `uses:` (the first use in each file that is not an import line) instead of `callers:`. On tsgo the callers are listed across packages (see the `tsgo-mono-brief-sumall` golden).
- `outline` has no gain on tiny files, where a Read is as cheap. It is for files of about 100 lines or more, and the guide says "large file". It does not list locals of functions, so a Read is still needed for bodies. The baseline Read is the whole file; an agent that already knows where to look reads a window instead, which `outline` then helps to find (its line numbers).
- In task 9 the baseline also lists a second, unrelated `mergePath` and is wrong. groot returns only the right symbol. A real agent would read more to tell them apart; the script does not.
- Small fixtures understate the gain. The baseline cost grows with file size; groot's output does not.
- The baseline is optimistic for grep. A real agent often reads whole files and more files than the script does.

## Latency

Warm p50 per tool is 1-3 ms on the fixtures, and at most 33 ms on hono (references and rename dry run), on Node 24. On Python (`pallets/click`, basedpyright 1.40.2) it is 1-5 ms for every tool, with `outline`, `symbol_brief`, `lsp_workspace_symbol` and `lsp_definition` with `kind: implementation` (the second `lsp_definition` row) included. These were 515 ms at first: basedpyright reports each references or implementation request as a progress, which made the next call wait a quiet period. The Python engine now tells readiness to ignore that progress (`ignoreProgress`). Raw numbers: `bench/results/latency.json` (`bun bench/latency.ts`). The first call in a project is cold: expect about 1.5 s on hono and up to 8 s on a large monorepo. The tool says "server warming up" and asks you to retry when it takes longer than 15 s.

## Duplicate servers (S5)

Run `bun bench/procs.ts` while several sessions or subagents are busy. It lists each groot process with its client, its working directory and its language servers, with process-tree RSS, and marks a root that has 2 or more servers as `DUPLICATE`. To keep samples for a week, run `bun bench/procs.ts --json >> ~/groot-procs.jsonl` (one line per run). It needs `ps`, and `lsof` on macOS.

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
- A workspace TypeScript 6 without `tsserver.js` makes the server fall back to the bundled TypeScript 6. A TypeScript 7 workspace uses the `tsgo` engine; these benchmarks were measured with `ts-ls`.
- `ts-ls` with an overloaded function: references without the declaration still list the overload signatures that the server's definition answer does not name (one of three is left out). tsgo leaves out all of them.
- `tsgo`: tsgo sees disk edits through its own file watcher, about 150 ms late. Before each `lsp_diagnostics` pull groot scans the root (up to 5000 source and `.json` files, no `node_modules` or dot dirs) and sends the edits to tsgo. Over 5000 files it pulls again after 250 ms instead, and a later watcher can still give the old answer.
