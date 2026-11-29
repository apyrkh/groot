## Context

All five tools are merged. This item adds proof and docs only. Scripts live in `bench/`, outside the package and outside `src/` lint rules (but still linted by biome and typechecked).

## Decisions

- **Latency:** `bench/latency.ts` spawns the built CLI on a fixture copy and the pinned hono clone (if present), warms every tool once, then times N calls (default 20) per tool and reports p50 and p95. Pure `node:child_process` JSON-RPC client; no MCP SDK.
- **Tokens:** local tokenizer `gpt-tokenizer` (o200k_base), dev-only dependency. A proxy: Claude's tokenizer is not public and differs by some percent. Ratios matter more than absolute numbers.
- **Baseline:** scripted and deterministic, the same answer as groot with as little reading as possible. Definition: `rg -n -w` only (the hit line holds the declaration, which is all groot returns). Type: `rg`, then a read of the declaration (whole file when it has 200 lines or fewer, else 30 lines from the doc comment). References: `rg` only (its hit lines match groot's snippets). Diagnostics: `tsc --noEmit`. Rename: `rg` + a read of each file + one `replace_all` edit per file. It is a "good agent" lower bound, not a naive one.
- **Count:** call text plus output text for every step, on both sides (groot's call text is the tool name plus JSON args). groot pages references with `offset` until every result is shown, and every page counts. The tool schema (`tools/list`, 948 tokens) is measured and reported once per session, apart from the per-task counts.
- **Tasks:** 5 on the local fixtures, 5 on hono (pinned SHA from spikes/README.md). Hono tasks are skipped with a note if the clone is missing; the committed JSON has all 10.
- **Clean-install test:** pack tarball, install into a fresh temp dir with empty HOME and npm cache, run `npx groot-mcp` (initialize + tools/list) and `bunx groot-mcp`. Done by a script `bench/smoke-install.sh`.

## Decisions without the user

- License: not decided by the user. Adding a LICENSE file only if package.json already names one; otherwise an open question.
- Clean-install test uses `npx -y -p <tgz> groot-mcp` and `bunx --package <tgz> groot-mcp` (a bare tarball path fails with "Permission denied"). `bunx` runs the `#!/usr/bin/env node` shebang, so it starts on Node. The Bun runtime is covered by the e2e tests.
- Node 22 is not installed locally and downloading it was blocked. It is covered by the CI `e2e-node` matrix (22 and 24): the five-tool e2e test, the lifecycle harness and the packed-install smoke test.
- `bench/` is typechecked (added to `tsconfig.json` include) but not linted by biome, since it uses `console.log` and `node:*` freely. It is not in the package `files`.
- `rg --sort path` keeps the baseline deterministic.
- Task 10 on hono edits `src/utils/url.ts` in the clone and reverts it in `finally`.
- OPEN QUESTION for the user: license. `package.json` names none, so no LICENSE file was added. Pick one (MIT is common) before `npm publish`.

## A6 checklist (evidence)

- Five tools on both fixtures: `test/integration/real-engine.test.ts`, `test/e2e.test.ts`, tool tests. Rename across packages: `test/tools/rename.test.ts`.
- Stdout purity: `test/e2e.test.ts` and `test/console.test.ts`.
- npx and bunx on a clean machine: `bash bench/smoke-install.sh` (both pass locally on macOS, Node 24; CI runs it in `e2e-node` on Linux, Node 22 and 24).
- Warm p50: `bench/results/latency.json` (Node 24), all at or under 32 ms; worst p95 130 ms.
- Token benchmark: `bench/results/tokens.json`, README table.

## Review (ship)

- Benchmark fairness fixes. The first run was biased both ways: definition baselines read a whole file that groot does not return (baseline too high); task 7 hovered a different symbol (the `getPath` option) than the baseline read (the function); groot's references counted only the first page of 30 of 69 refs (groot too low); the 60-line window started 30 lines above the declaration; rename used one edit per line, not per file. All fixed, then rerun: groot 2968 vs baseline 5309 tokens (was 2206 vs 6672). The schema cost is now measured (948), not estimated.
- Bench robustness: the client throws on `isError` or a "warming up" reply, rejects pending calls when the server dies, and survives non-JSON lines. The token script checks the hono SHA and restores the edited hono file on Ctrl-C. The latency JSON records the server's `node --version` (the old value was the bench script's own runtime).
- `bench/**` is now linted and formatted by biome, with `console` and `node:*` allowed there (dev scripts, not the server). This replaces the build decision above.
- CI `e2e-node` (Node 22 and 24) runs `bench/smoke-install.sh`, so `npx` and `bunx` on a packed tarball with empty caches are proven on Linux.
- README: local tarball install note; known limits completed from the archived designs.
