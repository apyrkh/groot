# Tasks

Start after `one-shot-cleanup` is merged. Each numbered group is one commit, and `bun run verify` is green after each. The goldens of the shell do not change in any of them.

## 1. Names

- [x] 1.1 Rename the operations by a script in `src/` and `test/` (not `test/bench/`), and the old names in `openspec/specs/`, also in Purpose and titles. Not in the lines of `shell-command` that forbid the old names, and not in `bench/`. Verify: a test fails on an old name in `src/`; no shell golden changed.

## 2. Files of the shell

- [x] 2.1 Move `ShellOutput`, `ShellDeps` and `fail` to one small file. Verify: no import cycle, also of types, between `shell.ts` and `grep.ts`.
- [x] 2.2 Move name lookup to `shell/resolve.ts`, with no other edit. Verify: `git diff --color-moved` shows only moved lines and imports.
- [x] 2.3 Remove `engineLinks` and `EngineLink`. Verify: type check.

## 3. Spikes and benchmark

- [x] 3.1 `bench/README.md` with the clones; `bench/.cache` in `.gitignore`, in the scripts and in their messages. Verify: `bun bench/tokens.ts` with no clones prints lines that point to it.
- [x] 3.2 Remove the repeat step of the benchmark flow. Verify: its tests.
- [x] 3.3 Delete `spikes/` and `test/bench/s17-read-classify.test.ts`; the lines on spikes in `.gitignore` and `docs/BENCHMARKS.md`; the pointer to git in `docs/history/README.md`. Verify: `rg spikes` finds only `docs/history/`, the OpenSpec archive and the reason lines of this change; the command in the README works.

## 4. CI and docs

- [ ] 4.1 `actions/checkout@v7`, `actions/setup-node@v7`, `permissions: contents: read`. Verify: CI is green, with no warning about an old Node version. (The file is changed; the CI run waits for the pull request.)
- [x] 4.2 Mark D12 item 5 as built in `docs/project-context.md`. Verify: review. No CHANGELOG line: users see no change.

## After the merge, for the shipper

The owner approved the tags. Not a task of the build, so it does not hold up the archive.

1. For each row of "Tags" in design.md, compare again: `npm view @apyrkh/groot@<version> gitHead` and `git show <commit>:package.json`. Stop at a difference.
2. `git tag v<version> <commit>` for the six rows, then push these six tags by name, not with `--tags`.
3. `git ls-remote --tags origin` lists all six with these commits.
