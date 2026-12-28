# groot

Control over your code: groot helps coding agents avoid mistakes. It is code navigation and safe refactors by a real language server. One command line is the API: the `groot` shell command. TypeScript strict, Bun-first, runs via `bunx` and `npx`.

## Where things live

- **`docs/project-context.md`: what and why.**
  - §1 has the locked decisions.
  - The top names the current build order (D12 now).
  - Part B has the roadmap: a proposed order, not locked.
- **`docs/history/`: finished plans and spike results.** Read it only for the reason behind something. A name such as A5 or D9 is a section there; its `README.md` is the index.
- **`CHANGELOG.md`: release notes.**
- **`openspec/` (OpenSpec): how, and the state.**
  - Each build-order item is one change, on a branch with the same name.
  - An archived change is a done item.
  - `openspec/specs/` describes what shipped.

## Skills

- `/dev`: status, what's next, and the loop over the build order.
- `/dev-build`: propose, build or continue one item, or make a small fix.
- `/dev-ship`: review the work, archive the change, open the pull request, and merge when CI is green.

Which way a change goes:

- **It changes what groot does (a written requirement):** a build-order item in `docs/project-context.md`, then an OpenSpec change.
- **It does not (docs, dev tools, a refactor, a fix back to the spec):** a `fix-<name>` branch and a pull request, no OpenSpec change.
- **An idea is still open:** `/openspec-explore`; write the outcome in `docs/project-context.md`.

## Commands

- `bun install`
- `bun run verify`: build, typecheck (`bun check`), lint (`bun lint`), format check (`bun fmt --check`) and tests. Run it before every commit.
- `bun check`: typecheck only (Bun's built-in checker). Do not name a script `check`: it would shadow this.
- `bun run test`: tests in parallel, with the test timeout; `bun run test test/shell.test.ts` runs one file. Plain `bun test` has a 5 s limit per test and runs one file at a time.

## Rules

**Before you write code, read [docs/coding-standards.md](docs/coding-standards.md)**: modules, errors, output, code and tests, each rule with its check. The rules to know without it:

- **stdout:** carries only the answer; logs go to stderr through the logger. Never use `console.log`.
- **Target:** tune for medium and large repos, not tiny ones. Do not add heuristics just to save a few tokens on small outputs (see §1 "Target" in `docs/project-context.md`).
- **Decisions and scope:** do not change a locked decision or the scope of the current build order without the user.
- **Branches:** never commit to `main`. All work goes through a pull request.

## Dogfood

groot runs on this repo through the `groot` shell command: `node dist/groot.js …`, or `groot` when it is on PATH. Build first:

- Fresh clone: run `bun install && bun run verify` once. Without `dist/groot.js` the command does not run.
- After code changes: run `bun run verify` to use the new build.
- The block below is `skills/groot/shell-instructions.md`. After a change of `src/guide.ts`, write the file again (`node dist/groot.js instructions > skills/groot/shell-instructions.md`) and paste it here; a test compares them.

## Code navigation: `groot` (on PATH)
`groot`: TypeScript and JavaScript code navigation by a real language server (CSS, HTML, JSON: outline, at, grep). It finds the place in code and gives exact line ranges, in subagents too. It replaces these guesses:
- `cat a.ts` to find one function → `groot outline a.ts`, then read the lines it names
- `rg -n X a.ts`, then `sed -n` around the hit (or `rg -n X -A20 a.ts`) → `groot def X`
- `rg "^export" a.ts` → `groot outline a.ts --exports` (several files: `src/*.ts`)
- `rg "it\(|test\(" a.test.ts` → `groot outline a.test.ts`
- `rg X src` for the uses of a symbol → `groot refs X`
Every answer has line ranges: read exactly those lines (`sed -n 40,80p a.ts`), not the whole file.
Before you change or delete a function, run `groot refs <name>` and `groot refs <name> --tests`: who uses it, and which tests.
Commands:
- `groot def <name> [<name> …]` - the source of a function, class or type; `--no-body`: only where; `--type`: a value's type
- `groot impl <name>` - implementations of an interface or a method
- `groot at <file>:<line>` - the function, member or test around a line (a window in a long one)
- `groot grep <pattern> [<path> …]` - text search; hits by function, with ranges
- `groot refs <name>` - every use, with its function; `--tests`: tests that use it
- `groot brief <name>` - signature, doc line, ref count and callers; `--body` adds the source
- `groot hover <name> <file>:<line>` - type and docs of a name, also a local
- `groot outline <file> …` - symbols with line ranges, export marks, test titles; `--exports`: exports only
- `groot symbols <query>` - symbols by part of the name
- `groot check <file> …` - errors and warnings after an edit, not of importers
- `groot rename <old> <new> [--dry-run]` - rename the real symbol in every file
- `groot mv <from> <to> [--dry-run]` - move a file and update every import
- Output is capped; a cut says how to read the rest: no `| head`.
- `grep` skips tests unless `--tests`.
- Several matches: one ready command per match (exit code 2); run the right one.
- Several commands fit in one shell line: `groot def A; groot refs B`.
- `groot --help` - all options
