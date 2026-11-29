## 1. Setup

- [x] 1.1 Save the `npm pack --dry-run --json` file list from `main` as the baseline
- [x] 1.2 Create `spikes/package.json` (private) with pinned `typescript-language-server`, `@vtsls/language-server`, `typescript@6` and a `typescript@7` alias; install with `bun install --cwd spikes` and commit its lockfile
- [x] 1.3 Add `spikes/.cache/` to `.gitignore`
- [x] 1.4 Write `spikes/lib/` with a minimal LSP client (spawn, Content-Length framing, request/notify, server-request replies) and a recorder for timestamps and RSS
- [x] 1.5 Choose two real repos (single package, and monorepo with project references), pin SHAs, and write them and the run commands in `spikes/README.md`. If no suitable monorepo exists, stop and ask the user
- [x] 1.6 Write the ground-truth script (expected references and rename results) for 3 symbols per repo

## 2. S1 engine bake-off

- [x] 2.1 Write `spikes/s1-engine-bakeoff.ts`: cold start to first correct definition, 5 runs per engine per repo
- [x] 2.2 Add RSS capture, references/rename correctness vs ground truth, and workspace-TS checks
- [x] 2.3 Add package size measurement for each engine with and without `typescript@6`
- [x] 2.4 Add the TS 7 caveat check (workspace TS 7, and `tsserver.path` pointing at TS 6)
- [x] 2.5 Run S1 and save results to `spikes/results/s1-*.json`
- [x] 2.6 Apply the S1 decision criteria. If a different default engine is suggested, stop and ask the user with numbers and a recommendation

## 3. S2 readiness signals

- [x] 3.1 Write `spikes/s2-readiness.ts`: log all server messages with timestamps, poll definition/references, 10 cold runs per engine per repo
- [x] 3.2 Add the repo B case of querying a file in a package opened second
- [x] 3.3 Implement the A5 wait-and-retry algorithm in the spike and count false empty or incomplete answers
- [x] 3.4 Run S2 and save results to `spikes/results/s2-*.json`
- [x] 3.5 Derive the signal table and the recommended A5 changes

## 4. S3 runtime parity

- [x] 4.1 Write the echo server script and `spikes/s3-runtime-parity.ts` with the Bun.spawn and node:child_process backends
- [x] 4.2 Add the load cases: payload sizes up to 10 MB, 200 in flight, split headers and multi-byte characters, heavy stderr, shutdown and kill
- [x] 4.3 Run the matrix (Bun.spawn on Bun, node:child_process on Node, node:child_process on Bun), 20 runs each, against the echo server and ts-ls
- [x] 4.4 Save results to `spikes/results/s3-*.json` and write adapter notes for `lsp-core`

## 5. Record and verify

- [x] 5.1 Write the S1 result (numbers, decision, date) into A4 and A7 of `docs/project-context.md`
- [x] 5.2 Write the S2 and S3 results and the adapter and A5 notes into A7
- [x] 5.3 Compare `npm pack --dry-run --json` with the baseline; the file lists must match
- [x] 5.4 Run `bun run check` and confirm it passes unchanged
