## Context

- `GUIDE_LINES` in `src/guide.ts` is the one source for the server `instructions`, the `groot_guide` prompt, the `groot://guide` resource and `skills/groot/SKILL.md` (written by `bun run gen:skill`, checked by a sync test). The guide is 241 of 250 tokens.
- The guide reaches the model in every groot session already. A `CLAUDE.md` block is a second, stronger channel: it is the user's own instruction, not a server's.
- The D5 hypothesis: agents follow their instruction file (like a CLAUDE.md that says "prefer `rg` over grep") more than server instructions.
- A/B harness (`bench/ab/`): arms are a string union in `stream.ts` (`hasGroot` = ends with `+groot`, `isRich` = starts with `rich`); each run is `claude -p` in a fresh copy of a pinned clone, `--setting-sources project,local`, so a project `CLAUDE.md` in the copy is loaded and user files are not. The pinned clones (hono, tse, click, mockito) have no `CLAUDE.md` or `AGENTS.md` of their own. The probe (`probe.ts`) checks what text reaches a fake API per arm.
- The `ab-rerun` item (D5 item 6) runs "the instructions arm from item 3". Paid runs need the user's OK.

## Goals / Non-Goals

**Goals:**
- A ready block that a user pastes into `CLAUDE.md` or `AGENTS.md`, short, in the "prefer X over Y" style.
- No drift between the block, its shipped file, the README and the tool list.
- The harness can run the block as an arm, proven at zero cost by the probe.

**Non-Goals:**
- Paid A/B runs (they are `ab-rerun`).
- Changing the server guide text or the tool descriptions.
- Client-specific variants (Codex, Copilot): the block uses plain tool names; the second-client check is in `ab-rerun`.
- An install command that writes into the user's `CLAUDE.md`.

## Decisions

### 1. The block: trigger lines with a short reason (recommended, 141 tokens)

```
## Code navigation (groot MCP)

When the groot tools are present, use them on code instead of text search:
- Who calls X, where X is used: `lsp_references`, not `rg`/grep. One call gives every use with its enclosing function; grep misses or adds lines.
- Rename a symbol: `lsp_rename`, not `sed`. It edits only the real symbol and lists the text mentions it left.
- Read one function or class: `lsp_definition` with `body: true`, not Read.
- What a large file holds: `outline`, not Read.
- After edits: `lsp_diagnostics` with the changed files.
```

Alternative: one short line in the style the user suggested (81 tokens):

```
## Code navigation (groot MCP)

- Prefer groot tools over text search on code when present: `lsp_references` (who calls X, where X is used), `lsp_rename` (renames), `lsp_definition` with `body: true` (read one function), `outline` (what a file holds), `lsp_diagnostics` (after edits).
```

Why the trigger lines are recommended:
- The `ab-test` problem was not that agents did not know the tools. `ToolSearch` loaded `lsp_references` in 5 runs and the agent still did not call it; agents judged `grep` "good enough". A reason ("grep misses or adds lines", "edits only the real symbol") answers that judgment. A bare "prefer" line does not.
- The user's own one-line style works for `rg` because models already know why `rg` beats grep. They do not know why groot beats grep, so the block must say it, once, for the two cases with evidence (callers: the `grep -v test` misses; renames: the `sed \b` no-ops and the overloaded `mergePath`).
- Trigger lines start with the task in the agent's words ("who calls X"), which is how the agent meets the case; the one-liner starts with the tool name.
- Cost: 60 tokens more per request in the `+instr` arms. §1 accepts some tokens for precision.
- Reasons only on the two rules with evidence; the other three stay bare to keep it short.

If `ab-rerun` shows no gain, the alternative is a one-line source change (Decision 2 keeps both forms cheap to swap); it is not a second arm in this change, to keep the rerun small.

Notes for both forms:
- Each rule names the task in the agent's words and the habit it replaces. The habits come from the `ab-test` transcripts: `grep`/`rg` plus `awk`/`sed` for callers, `sed`/`perl` for renames, Read for bodies.
- "When they are present" keeps the block safe in a session where groot is not connected.
- Plain names, no `mcp__groot__` prefix: every client shows the tool under its own name, and the server guide already uses plain names (the agents found the tools with them).
- Left out on purpose: `symbol_brief`, `lsp_workspace_symbol`, `lsp_hover`, `groot_status`, addressing. The server guide covers them; the block names only the cases with transcript evidence or a direct shell rival.
- The rename rule mentions the leftover list from `rename-leftovers`, so the agent uses it instead of searching again (7 of 8 hono runs searched by hand).

### 2. No drift: one small source, generated copies, tests (chosen over reusing the guide lines)

Options:
- **A. Reuse `GUIDE_LINES`** (the block = a header + a subset of guide lines). No new text, but the guide lines are written as "To X, call Y ..." sentences for a server; the user wants "prefer X over Y" one-liners. It would also put the same text twice into every request (server instructions + CLAUDE.md).
- **B. A separate, deliberately tiny source** (`INSTRUCTION_LINES` in `src/guide.ts`, next to the guide), with tests. Chosen.

How B stays in sync:
- `renderInstructions()` builds the block; `bun run gen:skill` also writes `skills/groot/agent-instructions.md`.
- Tests: the file equals the render; the README contains the render verbatim; at most 150 tokens; every tool name in backticks is in `allTools` and in `GUIDE`. If a tool is renamed or leaves the guide, a test fails.
- The two texts overlap only in tool names and triggers, which the tests pin. The wording can differ on purpose.

### 3. File in `skills/groot/`

`skills/groot/agent-instructions.md`: next to `SKILL.md`, in the npm `files` list already (`skills`). A plain markdown file with the block only, no front matter. Not named `AGENTS.md`, because tools that read `AGENTS.md` from any folder could load it by accident.

### 4. README

"Teach your agent" gets a short paragraph and the block in a fenced block: "Add this to your `CLAUDE.md` or `AGENTS.md`" plus a copy command for the shipped file. It stays the first way to teach the agent; the skill install stays as the Claude Code extra.

### 5. A/B arm wiring (in scope: small)

About 60 lines over 5 files, no new mechanism:
- `stream.ts`: two more arm names; `hasGroot` becomes "contains `+groot`"; a new `hasInstr` ("ends with `+instr`"); `ALL_ARMS` for validation, while `ARMS` (the default set) stays the four original arms, so the `full` preset and old results do not change.
- `run.ts` / `workspace.ts`: in `+instr` arms, copy the generated block file to `CLAUDE.md` in the copy and commit it with the neutral bench identity (the existing `applyAndCommit` pattern), so `workDiff` does not show it. The dry run prints it.
- `probe.ts`: the block's header line must be in the request text exactly in `+instr` arms. The probe runs all six arms.
- `report.ts`: `baselineTable` includes `${base}+groot+instr`; `aggregate` loops over `ALL_ARMS`.
- The paid measurement (block vs server instructions only) is in `ab-rerun`. This change runs only the probe, the self-test and a dry run.

## Decisions without the user

- The block wording above (trigger lines with a reason, recommended over the one-line form), the 150-token budget, the file name and the README placement.
- Option B for drift, with the four tests.
- Two `+instr` arms, not one: they cost nothing until a campaign names them, and `ab-rerun` can pick.

## Decisions by the user

- Style (the user, 2026-12-02): keep the block short and concise. The user suggested a few one-line rules that map a task to a groot tool versus `rg`/`sed`, like the "Environment" section of the user's own global instruction file ("Prefer these CLI tools over slower defaults when present: `rg` (grep), `fd` (find), ..."). Inspiration only: nothing personal is copied.
- Form (the user, 2026-12-02, follow-up): the one-line style is a suggestion, not a must; propose the form that works better for agents, with the short style as the alternative, and let the A/B arm measure it. Done in Decision 1 (trigger lines with a reason recommended; the one-liner is the alternative).

## Risks / Trade-offs

- `--setting-sources project,local` might not load a project `CLAUDE.md` in `-p` mode. The probe checks it before any spend; if it fails, the fallback is `--append-system-prompt` with the block, recorded as a weaker test of the real setup.
- A `CLAUDE.md` in the copy is also "project instructions" for the model, which may change its general behavior, not only tool choice. That is the real setup a user has, so it is the right thing to measure.
- Two channels with similar triggers add about 141 tokens per request in the `+instr` arms. §1 accepts some tokens for precision; `ab-rerun` measures the cost.
- The block may still not change behavior. Then `ab-rerun` says so, and the D5 question after item 6 (refactor-only groot) gets its data.

## Open Questions

- **Header text**: "Code navigation (groot MCP)" or no header (users paste under their own)? Recommendation: keep it; it makes the pasted block easy to find and remove.
- **Form**: trigger lines with a reason (141 tokens) or the one-line form (81 tokens)? Recommendation: trigger lines (Decision 1); swap to the one-liner only if `ab-rerun` shows no gain.
- **Imperative strength**: "use them ... instead of" or "always use"? Recommendation: keep "use ... instead of"; a stronger word is a later change if `ab-rerun` shows low use.
- **Both `+instr` arms in `ab-rerun`, or only `rich+groot+instr`?** Recommendation: both in the small rerun; `rich+groot+instr` is the user's real setup, `plain+groot+instr` the common one.
