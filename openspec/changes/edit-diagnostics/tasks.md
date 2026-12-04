## 1. Core

- [x] 1.1 `ctx.server` takes an optional `signal` for its readiness wait, and a lease acquired after the call answered is released; verify with a tool-core test.
- [x] 1.2 `src/tools/format/edit-errors.ts`: pure formatter for the block (new, left, not checked); verify with golden tests.
- [x] 1.3 `src/tools/edit-check.ts`: before and after reads on the diagnostics server, multiset diff, time cap, early warm-up; verify through the tool tests below.

## 2. Tools

- [x] 2.1 `lsp_rename`: before read after the plan, after read after the write, block in the answer; verify with real ts-ls tests (no new errors, a new error, dry run unchanged) and updated goldens.
- [x] 2.2 `lsp_move_file`: same, moved file under its new path; verify with a real ts-ls test where the moved file has an old error (not repeated), and updated goldens. A new error is tested through the rename (a server move that breaks an import is hard to make on purpose).
- [x] 2.3 `lsp_fix_imports`: the block with errors left replaces `errors left: N`; verify with updated goldens and the spec scenario.

## 3. Languages

- [x] 3.1 TS 6 workspace with tsgo main: errors come from ts-ls; verify with a test in the tsgo-default suite.
- [x] 3.2 Python: a rename on the Python fixture gets the block; verify with a python test.
- [x] 3.3 Java: the Java tests stay green (no Java-specific code). The errors line of a Java edit depends on how fast jdtls publishes, so the Java goldens check it apart.

## 4. Measure and docs

- [x] 4.1 Added time per call on the pinned hono clone, warm and cold; set `CHECK_CAP_MS` from it and write the numbers in design.md.
- [x] 4.2 A/B: `hono-move-url` and `hono-rename` with groot, before and after, a few repeats, sonnet, at most about $2; result in `docs/BENCHMARKS.md`; the README claims a gain only if the numbers show one.
- [x] 4.3 The README tool table mentions the block; the guide and the instructions block say the edit answers list new errors (other lines tightened to keep the token budgets); `bun run verify` green.
