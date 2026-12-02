## 1. Build

- [x] 1.1 Add `.mcp.json` with server `groot`, `node dist/cli.js`, no env. Verify: `bun run verify`, then the server starts with `node dist/cli.js` on stdin close without errors.
- [x] 1.2 Add to `CLAUDE.md` a short "Dogfood" note (build first, reconnect, `GROOT_JAVA_HOME` from shell) and the instructions block copied from `skills/groot/agent-instructions.md`. Verify: the block equals the file.
- [x] 1.3 Add a test in `test/mcp/guide.test.ts` that `CLAUDE.md` contains the file text. Verify: it passes, and fails when the block is edited.
- [x] 1.4 Run `bun run verify`. Check no local absolute path is in `.mcp.json` or `CLAUDE.md`.
