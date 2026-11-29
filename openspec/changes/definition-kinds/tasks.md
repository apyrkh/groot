## 1. LSP plumbing

- [ ] 1.1 `src/lsp/caps.ts`: `typeDefinition`, `implementation`; `src/lsp/server-handle.ts`: client capabilities; `test/fake-lsp/server.ts`: scenario for the two methods; verify with a caps unit test

## 2. The kind argument

- [ ] 2.1 `src/tools/format/definition.ts`: page input, header for implementations, `+K more → offset=K`, per-kind empty lines; verify with goldens `fmt-definition-*` (existing many-case updated, new `fmt-definition-impl*`, `fmt-definition-type-none`)
- [ ] 2.2 `src/tools/definition.ts`: `kind` and `offset` args, capability errors, dependents first and stable ask for `implementation`, sort and dedupe; verify with fake-server tests (no capability for both kinds, paging, default unchanged)
- [ ] 2.3 Fixtures: `shape.ts` in `core`, `app-a`, `app-b` (new files); goldens with ts-ls (`mono-definition-type`, `mono-definition-impl`, `single-definition-type`) and with tsgo (`tsgo-mono-definition-*`); verify `bun test test/tools`
- [ ] 2.4 `test/e2e.test.ts`: `lsp_definition` schema has `kind` and `offset`; schema budget test still passes

## 3. Guide and docs

- [ ] 3.1 `src/guide.ts`: the `kind` line (guide at or under 250 tokens); `bun run gen:skill`; verify the guide tests
- [ ] 3.2 `README.md`: the `lsp_definition` row names `kind`

## 4. Wrap-up

- [ ] 4.1 `bun run check` passes
- [ ] 4.2 Done-when check: goldens pass for each kind, including the interface with implementations in two packages
