## 1. Package and tooling

- [x] 1.1 Create `package.json`: name `groot-mcp`, ESM, `bin`, `files`, `engines`, scripts (`build`, `typecheck`, `lint`, `test`, `check`, `prepack`)
- [x] 1.2 Add dependency `@modelcontextprotocol/sdk` and dev dependencies (`typescript`, `@biomejs/biome`, `@types/bun`, `@types/node`); commit `bun.lock`
- [x] 1.3 Add strict `tsconfig.json`
- [x] 1.4 Add `biome.json` with the console and runtime-import rules and the adapter override
- [x] 1.5 Make `bun run check` build, typecheck, lint and test

## 2. Runtime adapter and logger

- [x] 2.1 Add the adapter interface and Bun and Node implementations in `src/runtime/`, with detection
- [x] 2.2 Add `src/logger.ts` writing to stderr through the adapter, with `GROOT_LOG` levels
- [x] 2.3 Unit tests for log levels and the runtime detection

## 3. MCP server

- [x] 3.1 Add `src/server.ts`: low-level `Server`, tools capability, empty `tools/list`
- [x] 3.2 Add `src/cli.ts`: shebang, redirect `console.log/info/debug` to stderr, stdio transport, exit on stdin close and SIGINT/SIGTERM
- [x] 3.3 Build to `dist/cli.js` and check the bin runs

## 4. Tests

- [x] 4.1 E2E test helper that spawns `dist/cli.js` with a given runtime (`bun` or `node`) and speaks JSON-RPC
- [x] 4.2 E2E: initialize and `tools/list` return zero tools under Bun and Node
- [x] 4.3 Stdout purity test: every stdout line is JSON-RPC, and a `console.log` is sent to stderr
- [x] 4.4 Shutdown test: stdin close exits with code 0
- [x] 4.5 Lint rule test (or scan test) for `node:*` and `Bun.*` outside the adapter

## 5. CI

- [x] 5.1 Add `.github/workflows/ci.yml`: `check` job on Bun, `e2e-node` job on Node 22 and 24
- [x] 5.2 Confirm `npm pack --dry-run` lists only `dist`, `package.json` and docs

## 6. Finish

- [x] 6.1 Run `bun run check`; try `npx` and `bunx` against the local pack and see zero tools
- [x] 6.2 Update the README status line if it is wrong after this change
