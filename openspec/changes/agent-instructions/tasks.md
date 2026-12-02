## 1. Block source and copies

- [ ] 1.1 Add `INSTRUCTION_LINES` and `renderInstructions()` to `src/guide.ts` with the design's block; verify with a unit test that the render starts with the header and holds one line per rule
- [ ] 1.2 Extend `scripts/gen-skill.ts` to also write `skills/groot/agent-instructions.md`; run `bun run gen:skill` and verify the file exists and `SKILL.md` is unchanged
- [ ] 1.3 Tests in `test/mcp/guide.test.ts`: the file equals the render; at most 150 tokens; every backticked tool name is in `allTools` and in `GUIDE`; each rule starts with its tool name: `lsp_references` with "who calls", `lsp_rename` with "rename", `lsp_definition` with `body: true`, `outline`, `lsp_diagnostics`; no rule line holds a negation ("not `" or ", not "); verify each fails when the source is changed by hand, then restore
- [ ] 1.4 README "Teach your agent": add the block verbatim with one line on where to paste it and the copy command for the shipped file; a test checks the README contains the render; verify `bun test test/mcp/guide.test.ts` passes
- [ ] 1.5 `npm pack --dry-run` lists `skills/groot/agent-instructions.md`

## 2. A/B arms (no paid runs)

- [ ] 2.1 `bench/ab/stream.ts`: add `plain+groot+instr` and `rich+groot+instr`, `ALL_ARMS`, `hasInstr`; `hasGroot` true for both new arms; `ARMS` stays the four originals; verify with a small unit test or the self-test that `--arms` accepts the new names and the default plan is unchanged
- [ ] 2.2 `run.ts` / `workspace.ts`: in `+instr` arms write the generated file as `CLAUDE.md` in the copy and commit it with the bench identity before the run; verify with `--dry-run --arms plain+groot+instr --tasks hono-rename` that the plan shows it and `workDiff` of a fresh copy is empty
- [ ] 2.3 `probe.ts`: the block header is in the request text only in `+instr` arms; run `bun bench/ab/run.ts --probe` on all six arms and verify every arm passes (no model call)
- [ ] 2.4 `report.ts`: `aggregate` over `ALL_ARMS`; `baselineTable` adds `${base}+groot+instr`; verify `--report --campaign full` rebuilds `ab-full.json` with no change
- [ ] 2.5 `docs/BENCHMARKS.md` "Agent A/B test": add the two arms in one line each; note the measurement is in `ab-rerun`

## 3. Wrap-up

- [ ] 3.1 `bun run verify` passes; no leftover language servers or `claude` processes after the probe
- [ ] 3.2 `docs/project-context.md` D5 item 3: mark built, with the block size and the probe result
