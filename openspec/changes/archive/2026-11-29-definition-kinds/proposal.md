## Why

An agent often needs the type of a value, or the classes that implement an interface, not only the declaration. Today it has to guess with grep. C8 item 7 adds a `kind` argument to `lsp_definition` (C1 plan choice: not two new tools). Done when golden tests pass for each kind, including an interface with implementations in two packages.

## What Changes

- `lsp_definition` gets an optional `kind`: `definition` (default, the v0.1 meaning), `type` (`textDocument/typeDefinition`) or `implementation` (`textDocument/implementation`).
- `implementation` opens dependent projects first, like `lsp_references`, and asks again until the list is stable. The list is sorted by path and position.
- New optional `offset` (default 0) pages the targets, so every cut says how to get more (A2). The cut line becomes `+N more → offset=K`. A page is 5 targets for `definition` and `type`, and 20 for `implementation`.
- `implementation` prints a header line `<symbol>: N implementations` (with ` (showing a-b)` when paged), then the same two-line targets as `definition`.
- No result prints `no type definition found ...` or `no implementations found ...`.
- A server without the capability gives a one-line error that names the fallback (like `outline`).
- Both TS engines are covered (ts-ls and tsgo). A new fixture file set on the monorepo: an interface in `core`, implementations in `app-a` and `app-b`.
- The guide gets one line for `kind`. `SKILL.md` is regenerated. README tool row updated.

## Capabilities

### Modified Capabilities

- `read-tools`: `lsp_definition` input and output.
- `agent-guide`: the guide names `kind`.
- `mcp-server`: `lsp_definition` schema has `kind` and `offset`.

## Impact

- Code: `src/lsp/caps.ts`, `src/lsp/server-handle.ts` (client capabilities), `src/tools/definition.ts`, `src/tools/format/definition.ts`, `src/guide.ts`, `skills/groot/SKILL.md` (generated).
- Tests: formatter goldens, real-engine goldens (ts-ls on both fixtures, tsgo on the TS 7 fixtures), fake-server tests (no capability, stable list), e2e schema, schema budget.
- Fixtures: new files only (`packages/*/src/shape.ts`); no existing line number moves.
- Docs: README, bench smoke client unchanged (it calls the default kind).
- No new dependencies, no change to a locked decision.
