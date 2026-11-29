## 1. Guide source

- [ ] 1.1 `src/guide.ts`: `GUIDE_LINES`, `GUIDE`, `GUIDE_BUDGET`, `renderSkill()`; verify with `test/mcp/guide.test.ts` (budget at most 250 tokens, topics present)
- [ ] 1.2 `scripts/gen-skill.ts`, `bun run gen:skill`, committed `skills/groot/SKILL.md`; verify the sync test passes

## 2. Server wiring

- [ ] 2.1 `src/mcp/server.ts`: `instructions`, prompt `groot_guide`, resource `groot://guide`, capabilities; verify with in-memory tests in `test/mcp/server.test.ts`
- [ ] 2.2 `test/e2e.test.ts`: instructions on initialize, prompt and resource listed and readable (Bun and Node)

## 3. Package and docs

- [ ] 3.1 `package.json` `files` adds `skills`; `bench/smoke-install.sh` checks the tarball lists `skills/groot/SKILL.md`
- [ ] 3.2 README install block (about 60-80 lines in total), tools table unchanged
- [ ] 3.3 `bun run check` is green and the schema budget test still passes
