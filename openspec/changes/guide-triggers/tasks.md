## 1. Baseline

- [ ] 1.1 On the branch, before any code change, run `bun run verify`; save the test count and the guide token count (249 expected)

## 2. Guide

- [ ] 2.1 In `src/guide.ts` drop "On tiny repos rg and tsc are fine." from the first line, and replace the `lsp_references` line with the trigger line from design.md Decision 1; verify the guide is at most 250 tokens (about 241 expected) with `bun test test/mcp/guide.test.ts`
- [ ] 2.2 Update the key-word list in `test/mcp/guide.test.ts` (design.md Decision 3) and add checks for "who calls" and no "tiny repos"; verify the tests pass
- [ ] 2.3 Run `bun run gen:skill`; verify `skills/groot/SKILL.md` changed only in those two lines and the sync test passes

## 3. Checks

- [ ] 3.1 Check that the schema budget test is unchanged and green (no tool file changed)
- [ ] 3.2 Run `bun run verify`; verify it is green with the task 1.1 test count
- [ ] 3.3 Stop any LSP or other processes left by the test runs
