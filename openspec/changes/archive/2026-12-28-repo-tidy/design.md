# Design

## Context

`one-shot-cleanup` changes what runs. This change moves and renames things, so its diff is long but simple. The goldens of the shell must not change by one byte.

## Pieces

| Piece | Used today? | Who uses it | Decision | Why |
|---|---|---|---|---|
| Operation names `lsp_*`, `symbol_brief`, `groot_status` | yes, inside only | shell, tests | rename | one name per command; a script can do it |
| Old names in `bench/` data and in the scan of old sessions | yes | results of 2026-12, `usage-scan` | keep | they name real calls in old files |
| Typed operations in place of string names | no | - | leave out | about 400 lines touched, no bug fixed by it today |
| `engineLinks`, `EngineLink` | no | nobody | remove | they fed the old server instructions |
| Split of `LanguageProvider` (`ServerSpec`) | no | extra servers fake 5 members | leave out | `handle.provider` is read in about 20 places in `core` and `tools`, so each would need a second way to the provider |
| Name lookup in `shell.ts` | yes | every command with a name | move to `shell/resolve.ts` | one job, about 330 lines, with its own tests |
| `ShellOutput`, `ShellDeps`, `fail` | yes | shell, grep | move to a small file | ends the type cycle and the second `fail` |
| `spikes/` | 5 files of `bench/` use its clone folder, one test imports it | bench | delete | the results are in `docs/history/` |
| Repeat of a call in the benchmark flow | no, no answer asks for it | nobody | remove | the text is gone |
| OpenSpec archive | yes | `/dev` | keep | it is the state |

## Specs

All 22 specs were read against the code. Wrong ones are corrected here or in `one-shot-cleanup`. `agent-guide`, `file-structure`, `file-writes`, `outline` and `position-resolution` need no change beyond names. In `shell-command` only the rule for build folders is old; where it names old tools, it forbids or describes them.

## Decisions

1. **Names in the specs are changed in place**, in the same commit as the code. As deltas this would copy about 50 requirements to change one word in each. The meaning does not change. Requirement titles with an old name change too.
2. **`impl` stays a kind of `def`** in the core, as today.
3. **Clones move to `bench/.cache`.** `bench/README.md` gets the table of clones with their commits and commands. The messages of the scripts point there.
4. **The spikes stay readable in git.** Commit `184dc52` is the last one that changed them. `docs/history/README.md` says so, with the command `git show 184dc52:spikes/README.md`.
5. **`retire_capabilities: true`** in `.openspec.yaml`: without it the archive refuses to delete a spec.
6. **Actions:** `actions/checkout@v7` and `actions/setup-node@v7` exist and run on Node 24. The new block on forks in checkout 7 is for `pull_request_target` and `workflow_run`, which CI does not use. The automatic cache of setup-node needs a `packageManager` field, which `package.json` does not have. `setup-bun@v2` is current.

## Decisions without the user

- No typed operations and no `ServerSpec`.
- Names in specs without deltas (decision 1).
- The test of the spike script S17 is deleted with the script.

## Tags

Checked on 2026-12-28: for each version, `gitHead` on npm is this commit, `package.json` there has this version, and the commit is on `main`. The old tags are plain (not annotated); these are too.

| Tag | Commit |
|---|---|
| `v0.10.0` | `dca2d6b04620eb79dc323a67431a97174df4ae89` |
| `v0.10.1` | `3f7432b7ff1be273baf16948149be804602b8c8c` |
| `v0.11.0` | `554dfaaabe40e516330b757d786c143b43a66383` |
| `v0.12.0` | `8d49017c9108b08fe7ccfb6f3824778f7efc5ced` |
| `v0.13.0` | `9e9d216e14bcf5f5d6788417f289952755eb0b4e` |
| `v0.14.0` | `9fa442c5b102997a5ea710ef729aa6282cea09b2` |

## Risks / Trade-offs

- [A script renames a word too many] → it changes only `src/`, `test/` (not `test/bench/`) and `openspec/specs/`; the spec lines that forbid the old names are left out by hand. The type check, the goldens and the new test on old names check the rest.
- [Open branches conflict with the names] → no other change is open. Build it right after `one-shot-cleanup`.
