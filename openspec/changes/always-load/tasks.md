## 1. Baseline

- [ ] 1.1 On the branch, before any code change, run `bun run verify`; save the test count (pass/skip/fail) and the `tools/list` token count (1159 expected)

## 2. Flag

- [ ] 2.1 Add optional `alwaysLoad?: boolean` to `ToolSpec` in `src/core/tool-core.ts` and set it on `renameTool` and `referencesTool`; verify `bun check` passes
- [ ] 2.2 In `toolList` (`src/mcp/server.ts`) add `_meta: { "anthropic/alwaysLoad": true }` only when the flag is set; verify `bun check` passes

## 3. Tests

- [ ] 3.1 Add a test in `test/mcp/` that `tools/list` has the key on `lsp_rename` and `lsp_references` and on no other tool; verify it passes
- [ ] 3.2 Verify `test/mcp/schema-budget.test.ts` still passes with no edit (about 1181 tokens, limit 1800)

## 4. Docs and checks

- [ ] 4.1 README: one line that Claude Code 2.1.285 or later loads `lsp_rename` and `lsp_references` without `ToolSearch`, and that `"alwaysLoad": false` in the server config turns it off
- [ ] 4.2 Run `bun run verify`; verify it is green with the task 1.1 test count plus the new test
- [ ] 4.3 Stop any LSP or other processes left by the test runs
