# Design

## Use

```text
bun bench/compare.ts [--base <git ref>] --repo <path> [--repo <path> …]
                     [--engine tsgo|ts-ls] [--runs <n>] [--show]
```

## Decisions

- **The owner approved the item and its goal on 2026-12-28.** The choices below are proposals of the plan. Change one when the code shows that it is wrong, and say so in the pull request.
- **Two builds.** The base is exported with `git archive` to a temp folder, then `bun install --frozen-lockfile` and `bun run build` run there. The other build is `dist/groot.js` of this checkout, built by the script first. So nobody compares with an old `dist`.
- **A copy of the repo, not a clone with linked `node_modules`.** In a monorepo, `node_modules/<package>` is a link to a folder of the repo. When `node_modules` itself is a link to the original, a real rename could follow it and edit the original. The script copies the whole folder with links kept as they are (`cp` with `verbatimSymlinks`, and copy-on-write where the disk has it). It stops when a link points into the original by an absolute path.
- **The repo must have no uncommitted changes in tracked files.** Then `git checkout -- .` in the copy resets it after each real rename.
- **The sample is chosen by rule, not at random:** sorted lists, evenly spaced. The same repo at the same commit gives the same calls. 40 reading calls over `outline`, `def`, `refs`, `brief`, `impl`, `at`, `grep`, `hover`, `symbols` and `check`; 15 dry renames.
- **Calls run one after another,** the base and the new build in turn. Parallel calls would change the times.
- **Correctness by files, not by printed places.** The printed list of a rename is capped. So the script runs the real rename in the copy, applies the edits of the TypeScript 6 language service (over the union of all configs of the repo) to the original texts, and compares the files. A refused rename is counted apart: it is not wrong.
- **Stability:** `--runs` real renames of the 5 most used members, each from a clean copy; the changed files must be the same each time.
- **A difference between the builds is not a failure.** The builder explains each one. Wrong or unstable renames of the new build give exit code 1.
- **Numbers only.** Names, paths and text of the repo stay out of the output unless `--show` is given, so the output can go into a pull request of this public repo.

## Limits

- TypeScript 6 is the judge. Where it does not link two places (a string key in `row[key]`), the script does not see the miss either.
- `mv` is compared by dry run only.
- vtsls is not covered.
