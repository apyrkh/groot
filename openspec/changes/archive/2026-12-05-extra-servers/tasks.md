## 1. Seam and lifecycle

- [x] 1.1 `ExtraServer` and `ExtraRequest` in `src/providers/types.ts`; the CSS Modules entry and the `extraServers` list in `src/providers/web/`; `cssmodules-language-server` 1.5.2 as a dev dependency; verify with `bun check`
- [x] 1.2 Readiness `initialize` (always ready) in `src/lsp/server-readiness.ts`; `ServerHandle.kill` / supervisor kill (SIGKILL, no shutdown, no restart); verify in `test/tools/extra-servers.test.ts` (a running extra server is `ready` in status; a killed one exits)
- [x] 1.3 Registry: lease an extra server by provider and root, and `kill(provider, root)` that aborts a start in progress; verify in `test/tools/extra-servers.test.ts` (the killed process is gone, the next call starts a new one)

## 2. Core fan-out

- [x] 2.1 `src/core/extra-servers.ts`: provider from a declaration, lookup (`node_modules/.bin`, PATH), the `wants` and capability checks, deadline per phase, kill and notes; `ctx.server(file, { extra })` starts them before the readiness wait; `ServerAccess.askExtra`; `ToolCoreDeps.extraServers` and `extraServersOff`; verify with the fake extra-server tests (merge input, deadline and kill, crash, missing binary, undeclared request, `wants`, off)
- [x] 2.2 `groot status` lists the extra servers (found / not found / off); verify with a status test and golden

## 3. Tools and shell

- [x] 3.1 `def`: tool argument `extra`, merged places with server names, labels when more than one server answered, CSS places get the enclosing rule as body; verify with goldens (merged, one server, CSS body)
- [x] 3.2 `hover`: texts per server, labelled when more than one; verify with goldens
- [x] 3.3 Shell: `extra: true` for `def` and `hover` when a file was given; not for `def <name>`; `--help` line; verify with shell tests
- [x] 3.4 `bootCore` wires the list and `GROOT_EXTRA_SERVERS=off`; verify with a test of the off switch

## 4. Real server

- [x] 4.1 Real-server test: tsgo plus `cssmodules-language-server` on a web fixture: `def` and `hover` at `styles.card`, status line, no leftover process; verify it passes in `bun run test`

## 5. Measure and docs

- [x] 5.1 Measure in the shell (node): `def`/`hover` at `styles.card` with and without the server installed, a `.ts` file without a style import, `refs` and `outline`, against the base build; record in design.md "Measured" and confirm the deadline
- [x] 5.2 README line; `docs/project-context.md`: D10 item 6 done, the two "The owner agreed on 2026-12-05." sentences replaced; verify by reading the diff
- [x] 5.3 `bun run verify` green; `openspec validate extra-servers --strict`; no leftover server processes
