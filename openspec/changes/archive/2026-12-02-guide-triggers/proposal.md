## Why

In the `ab-test` full run no agent called `lsp_references` on the two callers tasks (0 of 20); all used `grep` or `rg`, then 1-3 `awk`/`sed` calls to find enclosing names. Agents load tools with `ToolSearch` `select:<name>`, so before the call they see only tool names and the guide: the guide must carry the trigger. Two guide lines work against this: "On tiny repos rg and tsc are fine" gives a reason to skip groot, and the `lsp_references` line says how paging works, not when to use it. D5 item 2.

## What Changes

- The `lsp_references` guide line names the trigger: who calls X, or where X is used; one call gives every use with its enclosing function, while grep needs extra reads and can drop lines.
- The sentence "On tiny repos rg and tsc are fine" is dropped from the first line. The line still says groot is for medium and large repos (§1 Target).
- Paging and snippet details (`limit`, `offset`, `snippets`) leave the guide. They stay in the tool's argument descriptions.
- `skills/groot/SKILL.md` is regenerated with `bun run gen:skill`.
- Token budget unchanged (250). Measured: the guide goes from 249 to 241 tokens.

## Capabilities

### New Capabilities

### Modified Capabilities
- `agent-guide`: "Guide content" changes (trigger line added; tiny-repo sentence and paging text removed).

## Impact

- `src/guide.ts`, `skills/groot/SKILL.md` (generated), `test/mcp/guide.test.ts` (key-word list).
- No tool code, no schema change.
