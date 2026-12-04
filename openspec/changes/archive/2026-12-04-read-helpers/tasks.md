## 1. `groot at`

- [x] 1.1 `outline` data with every symbol (locals kept); MCP text unchanged
- [x] 1.2 `enclosingSymbol` (pure) and `formatAt` (pure, golden)
- [x] 1.3 The `at` command: several places, one `outline` per file, merged lines, error lines per place, exit codes
- [x] 1.4 Real-server tests on the `shell` fixture (`src/store.ts`) and bin tests

## 2. Several names in `groot def`

- [x] 2.1 The file rule (separator, `:<line>`, existing file, not a folder) and the groups; a file after a file is a usage error
- [x] 2.2 Answers in order, empty line between them, exit 0/2/1; single-name output unchanged
- [x] 2.3 Stub-core grammar tests and real-server tests

## 3. Help, block, docs

- [x] 3.1 `--help` with the new forms and the file rule (24 lines, limit 28)
- [x] 3.2 Two block lines, budget 410; README and `skills/groot/shell-instructions.md` in sync
- [x] 3.3 Measured numbers under D9 in `docs/project-context.md`

## 4. Verify

- [x] 4.1 `bun run verify` green after a merge of `origin/main`
