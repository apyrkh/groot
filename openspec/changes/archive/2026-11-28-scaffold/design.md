## Context

Greenfield repo, no source yet. Locked: TypeScript strict, Bun-first, Node fallback through a runtime adapter, npm package with `bin`, stderr-only logging (section 1). Tool code and LSP are out of scope here. Local tools: Bun 1.4, Node 24.

## Goals / Non-Goals

**Goals:**
- A package that `bunx` and `npx` start, and a client sees zero tools.
- A fast, single `bun run check`.
- Rules from CLAUDE.md enforced by tooling, not only by habit.

**Non-Goals:**
- Any tool, LSP client, provider, engine or document store.
- Publishing to npm (user step, item 8).
- A config file. Only `GROOT_LOG` is read.

## Decisions

- **MCP SDK:** `@modelcontextprotocol/sdk` (official), low-level `Server` with `StdioServerTransport`. The high-level `McpServer` only declares `tools` after a tool is registered, so with zero tools it would answer "method not found". We set `capabilities: { tools: {} }` and a `tools/list` handler that returns `[]`. Later items register tools on the same server.
- **Layout:** `src/cli.ts` (entry, shebang), `src/server.ts` (builds the server), `src/logger.ts`, `src/runtime/` (adapter). `test/` holds unit and e2e tests.
- **Runtime adapter:** `src/runtime/index.ts` exports an interface (`name`, `stderr write`, and later spawn/fs/which). Detection is `typeof Bun !== "undefined"`. Scaffold only needs `name` and a stderr writer. Spawn and fs come in `lsp-core`. Bun and Node implementations live in separate files in that folder.
- **Bin for both runtimes:** the package ships a built `dist/cli.js` with `#!/usr/bin/env node`. Build is `bun build src/cli.ts --target node --outdir dist` (SDK stays external, listed in `dependencies`). One JS file runs under Node (`npx`) and under Bun (`bunx` runs it too, and the adapter sees `Bun`). `files: ["dist"]`, `prepack` runs the build. `type: module`.
- **Stdout purity:** at startup, before anything else, `console.log/info/debug` are rebound to `console.error`. The e2e test spawns the built CLI, runs initialize, tools/list and stdin close, and checks that each stdout line is JSON-RPC.
- **Lint:** Biome (one tool for lint and format, no plugin setup, fast under Bun). Rules: `noConsole` (allow `error`/`warn`), and `noRestrictedImports` for `node:*` plus a `noRestrictedGlobals` rule for `Bun`, both turned off by an override for `src/runtime/**` and tests where needed. If Biome cannot express one rule, a small test greps for it (see tasks).
- **Tests:** `bun test` (A6). The e2e test runs the same built file with `bun` and with `node` as the child process, so one suite covers both runtimes.
- **tsconfig:** `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `module`/`moduleResolution` `Bundler`; target `ES2023`, `noEmit`, types `bun` and `node`.
- **CI:** GitHub Actions `ci.yml`. Job `check` (Bun, `bun install --frozen-lockfile`, `bun run check`). Job `e2e-node` (matrix Node 22 and 24, with Bun installed for build, runs the e2e test with the Node runtime). Triggers: pull_request and push to `main`.
- **Scripts:** `typecheck` = `tsc --noEmit`, `lint` = `biome check .`, `test` = `bun test`, `build`, `check` = typecheck + lint + test. The check runs the build first so the e2e test has a `dist`.

### Decisions without the user

- Biome as the lint and format tool (not ESLint + Prettier).
- Official MCP SDK with the low-level `Server`.
- Build to a single Node-compatible `dist/cli.js` with `bun build`; one bin for both `bunx` and `npx`.
- Package name `groot-mcp`, version `0.0.0`, ESM only, not published here.
- Node versions in CI: 22 and 24 (engines `>=22`).
- `GROOT_LOG` read in the logger; unknown value falls back to `info`.
- Server `name` is `groot-mcp`; version read from `package.json`.
- The runtime adapter also owns `onStdinClose`, `onSignal` and `exit`, so `cli.ts` has no runtime-specific code. The Bun adapter reuses the Node one (Bun implements `process`) and overrides stderr with `Bun.write`.
- `noRestrictedImports` uses a `patterns` group (`node:*`); `paths` does not match wildcards. Lint rules are tested by writing a probe file under `src/` and running `biome lint` on it.
- The console redirect lives in `src/stdio-guard.ts` so a test can run it.
- E2E runtimes are chosen with `GROOT_E2E_RUNTIMES` (default `bun,node`); the `e2e-node` CI job sets it to `node`. The e2e helper builds `dist` itself.
- The e2e test also checks that MCP `ping` returns an empty result.
- Review fixes: `@types/node` is pinned to `^22` to match the lowest supported Node (engines `>=22`); TypeScript stays on 7.x.
- Review fixes: lint also denies the `process` global and bare Node built-ins (`noNodejsModules`) outside the adapter; `GROOT_LOG` is read through `runtime.getEnv` and matched case-insensitively.
- Review fixes: every console method that prints to stdout (`log`, `info`, `debug`, `dir`, `table`, `group`, `count`, `time`, ...) is rebound to a stderr `Console` from the adapter. Stderr write errors (EPIPE) are ignored so they cannot crash the server.
- Known limit: ESM evaluates imports (the MCP SDK) before the console redirect runs. The SDK prints nothing at load time; a pre-import guard can come later if a dependency needs it.

## Risks / Trade-offs

- Biome may not express "no `node:*` outside the adapter" cleanly. Fallback: a tiny test that scans `src/` for it. Same rule, still enforced by `bun run check`.
- `bun build` output for Node must keep dependencies external, or the bin gets large. Checked by the e2e test and `npm pack --dry-run`.
- `bunx` may run the node shebang with Node when Node is installed. That is fine: both paths run the same file.
- A zero-tools server is not useful alone. It exists to prove the pipeline.
