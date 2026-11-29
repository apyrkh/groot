## Why

The five v0.1 tools all need the same base: a language server that starts on demand, is really ready before it answers, survives a crash, and never leaves zombie processes. Spike S2 showed that "first `$/progress` end" is too early and cross-package results stay incomplete until dependent projects are open, so this base must be built and tested before any tool. Build-order item 3 (`lsp-core`, A8) is that base, and it must stay transport-agnostic so a later CLI or daemon can reuse it (A3).

## What Changes

- Add a transport-agnostic `ToolCore`: `run(name, args, { root, signal }) → { text, isError }`. No MCP SDK types inside. It never throws and never reads `process.cwd()` or MCP roots.
- Add one neutral argument spec per tool. The MCP JSON schema and argument validation are derived from it.
- Add `ProviderRegistry` keyed by `(realpath root, languageId)`: lazy start, idle shutdown, `dispose()`, crash restart once.
- Add an LSP client over child stdio: Content-Length framing, requests with cancel, server-to-client requests, stderr piping and a last-lines buffer.
- Add readiness from S2: all `$/progress` tokens ended plus 500 ms quiet, 15 s cap, "warming up" state with elapsed time.
- Add the "open dependent projects" mechanism: scan for an identifier and `didOpen` one file per referencing project, then wait for readiness again. Tools use it later (`read-tools`, `lsp-rename`).
- Add the `LanguageProvider` and `Engine` interfaces and the TS provider: `typescript-language-server` by default, `vtsls` with `GROOT_TS_ENGINE=vtsls`, binary override with `GROOT_TS_SERVER_PATH`, project binary first, then bundled. Workspace TS 7 → bundled TS 6 plus a one-line warning.
- Extend the runtime adapter: spawn (one `node:child_process` backend), fs, realpath, which, file URIs, package resolution.
- Move the MCP front-end into its own folder. It resolves the root (MCP `roots`, else cwd), maps `tools/call` to `ToolCore`, and disposes the registry on shutdown. `tools/list` stays empty: v0.1 tools arrive in later items.
- Add a fake LSP server and test fixtures (single package and monorepo with project references).
- Add bundled dependencies: `typescript-language-server` and TypeScript 6.
- Update `docs/project-context.md`: A5 readiness text from S2 (approved), and the Part B daemon gate marked open (approved).

## Capabilities

### New Capabilities
- `tool-core`: the transport-agnostic tool entry point, its argument spec, result shape, errors and cancel.
- `lsp-lifecycle`: server start, readiness, dependent-project opening, idle shutdown, dispose, crash restart, registry keys.
- `ts-provider`: TS/JS file mapping, engine choice, binary and TypeScript resolution, TS 7 rule.

### Modified Capabilities
- `mcp-server`: `tools/list` comes from the core's tool table (still empty); `tools/call` goes through `ToolCore`; the root is resolved by the front-end; shutdown disposes all language servers.
- `project-tooling`: lint forbids MCP SDK imports outside the MCP front-end; integration tests also run with Node as the runtime in CI.

## Impact

- New code: `src/core/`, `src/lsp/`, `src/providers/`, `src/mcp/`; more methods in `src/runtime/`.
- Moved: `src/server.ts` → `src/mcp/server.ts`. `src/cli.ts` becomes the composition root.
- New runtime dependencies: `typescript-language-server`, TypeScript 6 (under an npm alias, because the dev `typescript` is 7). Package size grows by about 26 MB unpacked (S1).
- New tests: fake LSP server, fixtures, integration harness run under Bun and Node. CI e2e-node job runs it too.
- `biome.json`: new restricted-import rule for `@modelcontextprotocol/*`.
- Docs: A5 and Part B gated note in `docs/project-context.md`. §1 and the v0.1 scope do not change.
