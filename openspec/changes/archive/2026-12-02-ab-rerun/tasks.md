## 1. Harness

- [x] 1.1 Add the `rerun` preset (8 tasks, 5 repeats, cap $3, per-run cap $0.50, default arm `plain+groot+instr`); verify `bun bench/ab/run.ts --dry-run --campaign rerun` lists 40 runs and an estimate under $3
- [x] 1.2 Add `useRateTable` and the `rerun` report against the stored plain baselines; verify `bun run verify` passes
- [x] 1.3 Verify `--probe` and `--self-test --campaign rerun` pass

## 2. Paid run (main session, needs the user's OK on spend)

- [x] 2.1 Run `GROOT_JAVA_HOME=/opt/homebrew/opt/openjdk@25 bun bench/ab/run.ts --campaign rerun`; verify 40 runs, spent at most $3, no invalid runs
- [x] 2.2 Commit `bench/results/ab-rerun.json`

## 3. Results

- [x] 3.1 Write the results in `docs/BENCHMARKS.md` and D5 item 6 of `docs/project-context.md`, use rate first, with the reading rule applied
