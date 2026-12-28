# Tasks

## 1. The script

- [ ] 1.1 Two builds: the base from a git ref in a temp folder, and this checkout. Verify: the script prints both versions and commits; a wrong ref gives one clear error.
- [ ] 1.2 The copy of the repo, with the check of links and of uncommitted changes. Verify: a test with a small workspace whose `node_modules` links to its own package: after a run the original has the same files and the same `git status`.
- [ ] 1.3 The sample. Verify: a test: two runs on the same fixture give the same calls.
- [ ] 1.4 Same answers and median times per command. Verify: a test with two fake builds, one of which answers differently.
- [ ] 1.5 Stability with `--runs`. Verify: a test with a fake build that gives a different rename in one run: exit code 1.
- [ ] 1.6 Correctness against TypeScript 6. Verify: a test with a fake build that leaves out one place: exit code 1; a refused rename is counted apart.
- [ ] 1.7 Output without names or paths, and `--show`. Verify: a test.

## 2. Use

- [ ] 2.1 Run it on this repo and on two real projects, one of them a monorepo with separate test configs. Compare 0.14.0 with 0.15.0: on the monorepo, 0.15.0 is correct and stable. 0.14.0 should miss places there, but its result depends on how fast npm answers. Write only counts in the pull request.
- [ ] 2.2 `bench/README.md`, and the skills `dev-build` and `dev-ship`: the builder runs the script before the hand-over; the reviewer runs it once and spends the time on new cases. Verify: review.
- [ ] 2.3 The status of D13 in `docs/project-context.md`. Verify: `bun run verify` is green.
