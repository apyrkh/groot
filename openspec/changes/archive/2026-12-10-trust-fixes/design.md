## Context

See proposal.md for the why. This change is built on `shell-only` (the MCP server is gone, the package is `@apyrkh/groot` 0.9.0): it writes for the shell command only. The version stays 0.9.0.

What the experiments showed (throwaway fixtures outside the repo, groot built from `main`, both engines):

- **A.** A git repo with a workspace package `@acme/domain` and an app that imports it, `node_modules/@acme/domain` a symlink in the main checkout only, and `git worktree add .claude/worktrees/x`. From the worktree, on tsgo and on typescript-language-server alike:
  - `groot def homeTitle` lists `packages/domain/src/home.ts:5` and `../../../packages/domain/src/home.ts:5` (exit 2).
  - `groot symbols homeTitle` prints both (the second as an absolute path).
  - `groot refs homeTitle packages/domain/src/home.ts:5` says `no references found`: the app's import binds to the main checkout's copy.
  - `groot rename homeTitle titleOf packages/domain/src/home.ts:5 --dry-run` renames only the declaration (the app's two uses are "text mentions not renamed").
  - `groot def homeTitle apps/web/src/page.ts:4` answers with the main checkout's copy.
  - `groot grep` stays inside the worktree.
  - With `node_modules/@acme/domain` linked inside the worktree (what an install does), every answer is single and right.

  Cause: module resolution walks up from the worktree to the main checkout's `node_modules`, and the symlink's real path is the main checkout's package. The language server loads both copies. groot cannot change module resolution.
- **B.** A function `hiddenIds` plus same-named members. Both engines give the same matches and kinds: interface properties (`Filters.hiddenIds`, kind property), a class method (kind method), a type-literal property (kind property, no container), an enum member (kind enum member), a namespace function (`NS.hiddenIds`, kind function) and a local function (`outer.hiddenIds`, kind function). So "member" must come from the LSP kind, not from the container: a type-literal property has no container.
- **C.** A package with `tsconfig.json` (`types: []`, tests excluded) and `tsconfig.test.json` (extends it, `types: ["runner"]`, includes `test`), where `runner` declares the module `runner:test`. `tsc -p tsconfig.test.json` is clean; `groot check` gives `TS2307` and `TS7006` on both engines (also on a TypeScript 7 workspace, where tsgo answers diagnostics).
  - tsserver loads a config only when its file name is `tsconfig.json` or `jsconfig.json` (`getBaseConfigFileName` in TypeScript 6). Opening another file of the test project does not help, and `projectInfo` shows the test file in an inferred project.
  - tsserver's `openExternalProject` (root files plus compiler options) works. typescript-language-server forwards it through `typescript.tsserverRequest`. Tested through typescript-language-server with the options and file list from `tsc -p tsconfig.test.json --showConfig`, including a relative `paths` entry: `semanticDiagnosticsSync` with `projectFileName` set to the test config's path is clean, and a real type error added to the test file is still reported (`TS2322`). After `closeExternalProject` the false errors are back.
  - `tsc --showConfig` takes about 250 ms. The TypeScript 7 package has no JS API and tsgo has no external projects.

## Goals / Non-Goals

**Goals:**
- One fixture test per part that fails before and passes after.
- No change in a plain checkout or a repo without these cases: the new rules start only on their exact condition.

**Non-Goals:**
- Making module resolution in a worktree right (an install does that).
- Mapping single answers that point into the main checkout (`def` at a use) back to the worktree.
- A real check with the test config on tsgo.
- New flags, config or options.

## Decisions

### A. same-symbol-once

- **Main checkout of a worktree.** A new pure-ish core helper reads `<root>/.git`. When it is a file `gitdir: <dir>`, it reads `<dir>/commondir` (relative to `<dir>`). When that common dir's base name is `.git`, its parent is the main checkout. Anything else (a plain checkout, a bare repo, a missing or broken file) means "no main checkout". Both paths are real paths (the server reports real paths). This is git, not a language detail, so it lives in `src/core/`, and it reads files through the tool context.
- **Where the copy is dropped.** In `searchWorkspaceSymbols`, after the matches are collected: a match whose file is outside the root and inside the main checkout is dropped when the root holds a match with the same name and line in the file `join(root, relative(main, file))`. The rule needs no disk read: the twin must be among the matches. It covers the shown entries and `exact`. One symbol seen twice is one symbol, so this is not a guess. `total` counts the dropped copy out.
  - Alternative: drop in `resolveName` only (the D11 text). Rejected: `symbols` prints the same double, and one place is simpler.
  - Alternative: compare relative paths without git (any ancestor of the root). Rejected: git names the main checkout exactly.
- **`refs` and `brief`: ask at both copies (the owner's change: the real fix before a note).** `SymbolSearch` gets `twins`: for each dropped copy, the worktree file and the dropped path. When `resolveName` resolves a name to a worktree file with a dropped twin, the shell passes the twin's path to `lsp_references` and `symbol_brief` (arg `twin`). `searchReferences` then also asks `textDocument/references` at the same line and name in the twin, keeps only the twin's answers inside the root, merges them with the worktree's answers and removes duplicates.
  - Why no path mapping: the twin's answers in the main checkout are either its own package files (their worktree copies bind to the worktree's declaration, so the first request finds them) or the main checkout's own app files (not part of the worktree). The uses that the first request misses are worktree files whose imports bind to the main copy, and those are inside the root already. So "inside the root" is the whole filter, and a main checkout file never appears.
  - Measured on the fixture (both engines): the request at the main copy lists the worktree's app, the main checkout's app and the main checkout's package; the filter keeps the worktree's app only.
- **`rename`: a refusal in exactly this case.** When the target has a dropped twin, `rename` writes nothing and exits 1: `not renamed: imports in this worktree resolve to the main checkout's copy, <path>, so a rename here would miss uses; install dependencies in this worktree so the package resolves here, then rename again`. Without this, A would turn today's list (exit 2) into a direct half rename. Every other rename in a worktree works as today (a test covers one).
- `def`, `hover`, `impl`: as usual (the declaration text is right).
- `<path>` is printed as every other path (absolute, as it is outside the root). Wording is in `src/shell/format.ts` and locked by goldens.

### B. declaration-first

- **Member.** A match is a member when its LSP symbol kind is Method (6), Property (7), Field (8) or EnumMember (22). **Top level**: not a member and no container name. Both come from the server's `SymbolInformation`; `SymbolMatch` gets two booleans, `member` and `topLevel`, and `Candidate` carries them. `label` is not used (a provider may relabel). Review: the declaration must also be tier 1 (exported, outside tests): the server gives no container to a local inside a callback (`const exists` in a `test(…)` body), and on this repo `groot def exists` answered with such a local over the interface members.
- **Rule.** On the exact, uncut candidates after `onePerFile` (and after A): when exactly one candidate is top level and every other one is a member, the answer is for the top-level one. Any other mix (two top-level declarations, a namespace or local function, a cut search) keeps the list. The same rule applies to the declarations of a name in one given file (`groot def x src/a.ts`).
- **Commands.** `def` (also with `--type`), `refs`, `brief`, `hover`. Not `rename`: a write needs an exact target, so it keeps the list and exit 2, as the owner's rule says. Not `impl`: its targets are mostly interface methods, which are members, so the shortcut would point it away from them.
- **Note**, one last line after the answer, at most 3 members by rank, then the rest by count. The commands carry the user's flags:
  - `also members: Filters.hiddenIds → groot def hiddenIds src/b.ts:2; Prefs.hiddenIds → groot def hiddenIds src/b.ts:5; Store.hiddenIds → groot def hiddenIds src/b.ts:8; +2 more → groot symbols hiddenIds`
  - With one member: `also a member: Filters.hiddenIds → groot def hiddenIds src/b.ts:2`.
- **Exit code** 0: it is an answer.

### C. check-test-config

- **Which files.** The TS provider finds the owner the same way for both engines: the nearest folder with `tsconfig.json` (a nearer `jsconfig.json` ends the search: that is the file's project); the test config must list its own `include` or `files` (review: one with `extends` and no `include` would claim every file that `tsconfig.json` leaves out); its config does not own the file (the existing `compile().owns`, following its `references`); a sibling config in that folder whose name matches `TEST_CONFIG`, not linked by `references` or `extends` of `tsconfig.json`, exists. These are the files that `isolatedTsDirs` and `unownedTsFiles` already treat as isolated. Any other file is checked as today.
- **typescript-language-server (and vtsls, which shares `tsserverDiagnostics`): the real fix.** For such a file, before the diagnostics requests:
  1. Run `tsc -p <test config> --showConfig` with the `tsc` of the TypeScript that the server runs (the folder of `tsserverPath`), through `runtime.spawn`. Read `compilerOptions` and `files`. When several test configs qualify, the first by name whose `files` hold the file wins.
  2. `openExternalProject` with `projectFileName` = the test config's path, the files as absolute paths and the options as `--showConfig` prints them. Once per config per server.
  3. Send the three `*DiagnosticsSync` requests and the `projectInfo` of the lag check with `projectFileName`.
  - On failure (`tsc` exits non-zero, the output is not JSON, the request fails), the file gets the fallback section below. No temporary config file is written.
  - Review: when `tsc` read every candidate config and none lists the file, it is not theirs, and it is checked as before.
  - Review: `--showConfig` prints path options relative to the config's folder, and an external project has no config file, so tsserver would read them from its own working directory (false errors for a config below the root). `typeRoots`, `rootDirs`, `baseUrl`, `rootDir`, `outDir`, `outFile`, `declarationDir`, `tsBuildInfoFile` and the targets of `paths` are made absolute first.
  - Alternatives tested or read: opening a file of the test project first (no effect: tsserver never loads `tsconfig.test.json`); an external project with the test config as a root file (tsserver accepts only `tsconfig.json` and `jsconfig.json` there); loading the TypeScript API in process (works, but brings about 100 MB into the groot process, and the API is gone in TypeScript 7; `--showConfig` gives the same data from the project's own `tsc`).
- **tsgo: the fallback.** tsgo answers diagnostics only on TypeScript 7 workspaces, and it has no external project. For such a file the diagnostics result says "not checked" with a reason from the provider, and the file gets its own section, as `not finished` does:
  - `src/lib.test.ts — not checked`
  - `(it belongs to tsconfig.test.json, which tsgo cannot load; run the project's own check for that config)`
  - On a failed ts-ls attempt the reason says `which groot could not load`.
  - The file is not in the `clean:` line; it gives neither exit 1 nor exit 3 by itself.
- **Layering.** The owner rule and the reason text live in the TS provider and engine. The diagnostics result type gets one optional field (`notChecked?: string`), and the diagnostics tool and formatter print it with no language word of their own.
- **Size.** C is a bit smaller than A, B and D together (estimate below), so all four ship in this change.

### D. small-traps

- **Body cut.** `BODY_SOFT_LINES = 20`. A body of at most `BODY_MAX_LINES + BODY_SOFT_LINES` (80) lines is printed whole. A longer body prints 60 lines and the cut line, as today, so the cut line always hides more than 20 lines. One function (`bodyLines`) serves `def`, `brief --body` and `at`, so all three follow. Evidence: 13 of 32 cuts hid 12 lines or fewer.
- **`\|` in `grep`.** A hint, not a rewrite. Rewriting `\|` to `|` would make a search for a literal `||` (`\|\|`) match every line. When the pattern is a regex (no `-F`), holds `\|`, and the search has no hits, one note line follows `no hits`: `(in groot grep | is the alternation and \| is a literal |; try: groot grep '<pattern with | for \|>' <paths> <flags>)`. Only `\|` is changed in the suggestion. `\(` and `\)` are left alone: they are not in the evidence, and in a JS regex they are a literal paren that a search may really want.
- **Foreign flags (the owner's change).** `def --body` and `grep --no-tests` ask for what groot does by default, so they are accepted with no error and no note (`body` is already a flag of `brief`; `no-tests` becomes a flag of `grep`). With their opposite (`--no-body`, `--tests`) they are the `cannot be used together` error. The others stay errors (exit 1), from one table in `src/shell/format.ts`, checked in `parseArgv` before "unknown flag":
  - `--include`, `--exclude`, `--exclude-dir`, `-g`, `--glob` (also with `=value`): `groot grep has no <flag>: tests are left out unless --tests, and a path narrows the search: groot grep <pattern> <path>`.
- **Exit code 2 stays.** Of the 109 lists, A removes 35 and B removes 39, so about 35 remain (31 of them real ambiguity). A list still means "no answer yet, pick one". A `&&` chain that stops there stops at the right place, and an exit 0 would hide that the step did not run. A multi-name `def` with one list keeps exit 2, as one failed name keeps exit 1. The broken `&&` chains (2 cases) and the "failed" mark drop with the number of lists.

### Decisions without the user

- Mine: A adds the `rename` refusal (not in the D11 text). Without it, the dedupe turns a list into a half rename.
- Owner: `refs` and `brief` ask at both copies instead of a note; `rename` refuses only for a symbol with a twin.
- Mine: the twin's answers are filtered to the root, with no path mapping (see A).
- Mine: A drops the copy in the workspace symbol search, not only in `resolveName`, so `symbols` is fixed too.
- Mine: B uses the LSP kind for "member" (Method, Property, Field, EnumMember) and excludes `impl` as well as `rename`.
- Mine: B's note shows at most 3 members, then `+N more → groot symbols <name>`.
- Mine: C uses `tsc --showConfig` and a tsserver external project for typescript-language-server; tsgo gets the `not checked` section. A `not checked` file does not change the exit code.
- Mine: D's soft cap is 20 lines on top of 60 (whole up to 80); `\|` gets a hint, not a rewrite; `--include` and the like stay exit 1 with a specific message; exit 2 stays.
- Mine: C has one engine hook, `EngineSetup.diagnosticsCheck` (runs before the diagnostics of a file; a result means "not checked"). The ts-ls and vtsls hook opens the external project and remembers its name for the three requests and `projectInfo`; the tsgo hook only says "not checked". The result carries the config's absolute path and the rest of the reason (`NotChecked`), so the tool prints the path like every other path and adds no language word.
- Mine: C's owner rule also asks the test config itself (the clear-case rules of `owners.ts`), so the reason names a config that includes the file, on tsgo too.
- Mine: the C fixture finds the runner types through `typeRoots: ["./types"]`, not `node_modules/@types` (a `node_modules` folder is not committed), and they declare a global (`check`), not a module: `bun test` loads every `*.test.ts` under `test/`, so the fixture's test file must load without the runner. The cause is the same (`types: []` in `tsconfig.json`).
- Owner: `def --body` and `grep --no-tests` are accepted. Mine: with their opposite flag they are the `cannot be used together` error.
- Review: B's declaration must be tier 1 (exported, outside tests); A's twin is also found for a place given by the agent (`refs`, `brief`, `rename`, in a linked worktree only); C makes the path options absolute, asks a test config for its own `include` or `files`, and checks as before a file that `tsc` lists in no test config; the help says that `check` exits 0 for a `not checked` file.

## Risks / Trade-offs

- [A: a worktree outside the main checkout, such as `../repo-wt/x`, does not resolve upward into the main checkout, so there is nothing to drop; the rule only acts when a twin match is really present] → no risk of dropping a real second symbol: same file path relative to each checkout, same line, same name.
- [A: `refs`, `brief` or `rename` at a place (no name search) in such a worktree would miss the uses that bind to the main copy, and `rename` would write half] → review: with a place, these three run the name search too, only when the root is a linked worktree (a plain checkout reads only `.git`), and take the twin from it.
- [A: the second request costs one more `textDocument/references`] → only when a twin was dropped.
- [B: a top-level declaration in a test file plus members in source picks the test declaration] → rare; the note shows the members with commands.
- [C: `tsc --showConfig` costs about 250 ms per test config per call] → only for files that match the owner rule; one run per config per process.
- [C: an external project stays open in the one-shot server] → the process exits after the call; no long-lived server after `shell-only`.
- [C: verified on typescript-language-server, not on vtsls] → vtsls shares `tsserverDiagnostics`; the integration test runs on ts-ls and tsgo; vtsls is left to the same code.
- [Spec deltas: `shell-only` edits `Flags` and `Check files` of `shell-command`] → this change only ADDs requirements to `shell-command` and MODIFIES only "Never guess", which `shell-only` does not touch. Before archive, check the deltas against the specs as `shell-only` left them.

## Size

About 600 to 800 lines with tests. A: about 120 in code (helper, drop, note, refusal) plus a worktree fixture helper. B: about 80. C: about 180 (owner rule, `--showConfig` run, external project, `projectFileName`, the `not checked` section). D: about 60, plus four goldens that move.
