## 1. Setup and runtime adapter

- [x] 1.1 Add dependencies `typescript-language-server@6.1.0` and `typescript-6` (`npm:typescript@6.0.3`); commit `bun.lock`; verify `bun install --frozen-lockfile` and `bun run check` pass
- [x] 1.2 Add `biome.json` rule: `@modelcontextprotocol/*` imports allowed only in `src/mcp/` and `src/cli.ts`; add a lint probe test in `test/lint-rules.test.ts` that fails for an import in `src/core/`
- [x] 1.3 Extend the runtime adapter with `spawn` (one `node:child_process` backend, drain-aware write, stderr always read), `readFile`, `stat`, `readdir`, `realpath`, `exists`, `which`, `cwd`, `toFileUri` (always `%40`), `fromFileUri`, `resolvePackageDir`; verify with unit tests under Bun, including a path with `@`

## 2. LSP layer

- [x] 2.1 `src/lsp/framing.ts`: one-buffer encode and chunk-list decoder; verify unit tests for split header, split UTF-8, many messages per chunk and a 10 MB body
- [x] 2.2 `src/lsp/client.ts`: requests with ids and abort (`$/cancelRequest`), notifications, server-request handlers with `-32601` default; verify unit tests over an in-memory pipe
- [x] 2.3 `src/lsp/caps.ts`: parse capabilities into plain values (number or object `textDocumentSync`, position encoding); verify unit tests
- [x] 2.4 `src/lsp/readiness.ts`: token tracker, quiet timer, diagnostics fallback, cap, re-arm on new begin; verify unit tests with a fake clock for every readiness scenario in the `lsp-lifecycle` spec

## 3. Providers

- [x] 3.1 `src/providers/types.ts`: `LanguageProvider`, `Engine`, `ReadinessConfig`; verify typecheck and that the file has no TS-specific names
- [x] 3.2 TS provider: extensions, languageIds, root markers, ignored dirs, project key (package dir + spec/build); verify unit tests
- [x] 3.3 TS engines: ts-ls (default) and vtsls, `GROOT_TS_ENGINE` with warning on unknown, binary order (override, `node_modules/.bin`, injected `which`, bundled), not-found error; verify unit tests with temp dirs
- [x] 3.4 TypeScript pick: workspace TS < 7 with `lib/tsserver.js`, else bundled TS 6, warning for TS ≥ 7, ts-ls `initializationOptions` and vtsls configuration, `$/typescriptVersion` logged; verify unit tests

## 4. Server handle and registry

- [x] 4.1 Fake LSP server `test/fake-lsp/server.ts` and a test-only `.fake` provider, with every scenario listed in design.md; verify a smoke test that runs initialize/shutdown against it
- [x] 4.2 `src/lsp/server-handle.ts`: spawn, initialize/initialized, server requests, minimal open-doc map with `didOpen`, stderr prefix and 50-line buffer, shutdown (`shutdown` 2 s, `exit`, 3 s wait, SIGKILL); verify fake-server tests for handshake, configuration request, chatty stderr and hung shutdown
- [x] 4.3 Crash restart once with re-open and readiness reset; second crash → failed key with last 10 stderr lines; verify fake-server tests for both cases and for pending requests failing on crash
- [x] 4.4 `src/core/root-key.ts` and `src/core/registry.ts`: realpath key, outside-root key (git toplevel, else root marker), no-provider error, shared start promise, idle timer with in-flight guard, idempotent `dispose()`; verify tests for symlinked root, outside root, concurrent first calls (one spawn), idle shutdown with a short `idleMs`, dispose
- [x] 4.5 `src/core/dependents.ts`: walk, whole-word match, group by project key, skip open groups, cap 12 and 50 000 files, then wait for readiness again; verify fake-server tests for groups, already-open and cap

## 5. ToolCore and MCP front-end

- [x] 5.1 `src/core/args.ts`: `ArgSpec`, `ToolSpec`, `toJsonSchema`, `validateArgs`; verify unit tests for schema output and argument errors
- [x] 5.2 `src/core/tool-core.ts` and `src/core/notes.ts`: `run(name, args, { root, signal })`, `ctx.server(file)`, unknown tool, thrown errors, cancel, warming note, injected deps; verify unit tests with a test tool table and two independent instances
- [x] 5.3 Move `src/server.ts` to `src/mcp/server.ts`: `tools/list` from the table, `tools/call` → `run` with the request signal; add `src/mcp/roots.ts` (roots/list, cwd fallback, list_changed); verify unit tests with a one-tool table and both root cases
- [x] 5.4 `src/cli.ts` composition: runtime, logger, TS provider from env, core with an empty tool table, shutdown = `core.dispose()` + `server.close()` within 5 s; verify e2e: `tools/list` empty, `tools/call` unknown tool gives `isError: true`, stdout pure, exit 0 on stdin close and SIGTERM, under Bun and Node

## 6. Real engine, runtime parity and architecture guards

- [x] 6.1 Fixtures `test/fixtures/single/` and `test/fixtures/monorepo/` (three packages, project references, one symbol used across packages); verify `tsc -b` with the bundled TS 6 is clean on both
- [x] 6.2 Real-engine tests with ts-ls: start, readiness before cap, correct definition, dependents then complete cross-package references, SIGKILL → restart and answer, dispose → server and `tsserver` children gone; verify they pass locally with 30 s timeouts
- [x] 6.3 `test/integration/harness.ts` and its test: bundle with `bun build --target node`, run start/readiness/restart/exit against the fake server and ts-ls under `bun` and `node`; verify both runtimes pass
- [x] 6.4 Scan test: no `cwd(`, `process.` or `@modelcontextprotocol` in `src/core`, `src/lsp`, `src/providers`; verify it fails on a probe file and passes on the tree
- [x] 6.5 CI: e2e-node job also runs the integration test with `GROOT_E2E_RUNTIMES=node`; verify the workflow runs green on the pull request

## 7. Wrap-up

- [x] 7.1 Run `bun run check` and `npm pack --dry-run`; verify both pass and the pack lists `dist` plus the new dependencies only in `package.json`
- [x] 7.2 Check `docs/project-context.md` A5 and the Part B gated note match what was built; verify `openspec validate lsp-core --strict` passes
