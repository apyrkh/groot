## Why

In the `ab-test` full run agents called groot in 20 of 80 groot-arm runs, only for renames. The only groot text they saw was the server `instructions`. The user's view (D5): adoption is mainly a matter of the agent's own instructions, like a CLAUDE.md that says "prefer `rg` over grep". groot has no ready text for that file today. D5 item 3.

## What Changes

- A short, ready block for a user's `CLAUDE.md` or `AGENTS.md`: a header, one line that says to use the groot tools on code instead of text search, and five rules that start with the tool name, then the case in the agent's words, then what the tool gives (`lsp_references`: who calls X, where X is used; `lsp_rename`: rename a symbol; ...). No per-rule negations. At most 150 tokens, client-neutral (plain tool names, no client prefix). The wording was approved by the user (design.md Decision 1).
- One source: the lines live in `src/guide.ts` next to the guide lines. The block is generated into `skills/groot/agent-instructions.md` (shipped in the npm package, like `SKILL.md`) and pasted into the README "Teach your agent" section. Tests keep both copies equal to the source, keep the block within a token budget, and check that every tool it names is a real tool that the guide also names.
- A/B harness: two new arms, `plain+groot+instr` and `rich+groot+instr`. They are the `+groot` arms plus the block as `CLAUDE.md` in the repo copy (committed in the copy before the run, so it is not part of the agent's diff). The isolation probe checks that the block is present only in these arms. The report shows each new arm in its own baseline's table. No paid run here: the measurement is the `ab-rerun` item (D5 item 6).

## Capabilities

### New Capabilities

### Modified Capabilities
- `agent-guide`: new requirements "Agent instructions block" and "Instructions block copies match the source".
- `benchmark`: "Agent A/B arms" (two instructions arms), "Run isolation" (a project `CLAUDE.md` only in the instructions arms, checked by the probe) and "Report by baseline" (the instructions arm in its baseline's table).

## Impact

- `src/guide.ts` (instruction lines and a render function), `scripts/gen-skill.ts` (also writes the new file), `skills/groot/agent-instructions.md` (new, generated), `README.md` ("Teach your agent"), `test/mcp/guide.test.ts`.
- `bench/ab/stream.ts`, `run.ts`, `probe.ts`, `report.ts`, `workspace.ts` (arm names, writing `CLAUDE.md` into the copy, probe and report).
- No tool code, no schema change, no change to the server `instructions` text.
