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

### 1. The block: tool name first, then the case and what it gives (decided by the user)

```
## Code navigation (groot MCP)

When the groot tools are present, use them on code instead of text search:
- `lsp_references`: who calls X, where X is used. Every use with its enclosing function, in one call.
- `lsp_rename`: rename a symbol. Edits only the real symbol and lists the text mentions it left.
- `lsp_definition` with `body: true`: read one function or class.
- `outline`: what a large file holds.
- `lsp_diagnostics`: after edits, with the changed files.
```

Why this form:
- The `ab-test` problem was not that agents did not know the tools. `ToolSearch` loaded `lsp_references` in 5 runs and the agent still did not call it; agents judged `grep` "good enough". So the two rules with evidence (callers, rename) say what the tool gives; the other three stay bare to keep it short.
- No "not `rg`", "not `sed`" per line (the user's call): the case in the agent's words ("who calls X") already marks the moment, and a negation can prime the habit it names. The contrast with text search is said once, in the second line.
- Tool name first (the user's call): a person who reads the pasted file sees the tools at a glance; the agent still meets the case in the same line.
- Dropped: the one-line form (81 tokens) and the first draft with "not X" per line. If `ab-rerun` shows no gain, the block is a one-place source change (Decision 2).

Notes:
- Each rule names the task in the agent's words. The habits it targets come from the `ab-test` transcripts: `grep`/`rg` plus `awk`/`sed` for callers, `sed`/`perl` for renames, Read for bodies.
- "When they are present" keeps the block safe in a session where groot is not connected.
- Plain names, no `mcp__groot__` prefix: every client shows the tool under its own name, and the server guide already uses plain names (the agents found the tools with them).
- Left out on purpose: `symbol_brief`, `lsp_workspace_symbol`, `lsp_hover`, `groot_status`, addressing. The server guide covers them; the block names only the cases with transcript evidence or a direct shell rival.
- The rename rule mentions the leftover list from `rename-leftovers`, so the agent uses it instead of searching again (7 of 8 hono runs searched by hand).

### 2. No drift: one small source, generated copies, tests (chosen over reusing the guide lines)

Options:
- **A. Reuse `GUIDE_LINES`** (the block = a header + a subset of guide lines). No new text, but the guide lines are written as "To X, call Y ..." sentences for a server; the user wants short rules that start with the tool name. It would also put the same text twice into every request (server instructions + CLAUDE.md).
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

- The 150-token budget, the file name and the README placement.
- Option B for drift, with the four tests.
- Two `+instr` arms, not one: they cost nothing until a campaign names them, and `ab-rerun` can pick.

## Decisions by the user

- Style (the user, 2026-12-02): keep the block short and concise. The user suggested a few one-line rules that map a task to a groot tool versus `rg`/`sed`, like the "Environment" section of the user's own global instruction file ("Prefer these CLI tools over slower defaults when present: `rg` (grep), `fd` (find), ..."). Inspiration only: nothing personal is copied.
- Form (the user, 2026-12-02, follow-up, superseded by the next two): the one-line style is a suggestion, not a must; propose the form that works better for agents, with the short style as the alternative, and let the A/B arm measure it.
- No negations (the user, 2026-12-02): no "not `rg`/grep" or "not `sed`" per rule; say what the tool does and gives. The contrast with text search stays once, in the second line.
- Tool name first (the user, 2026-12-02): each rule starts with the backticked tool name, then the case, then what it gives. The user approved the final block in Decision 1 as written.

## Risks / Trade-offs

- `--setting-sources project,local` might not load a project `CLAUDE.md` in `-p` mode. The probe checks it before any spend; if it fails, the fallback is `--append-system-prompt` with the block, recorded as a weaker test of the real setup.
- A `CLAUDE.md` in the copy is also "project instructions" for the model, which may change its general behavior, not only tool choice. That is the real setup a user has, so it is the right thing to measure.
- Two channels with similar triggers add about 140 tokens per request in the `+instr` arms. §1 accepts some tokens for precision; `ab-rerun` measures the cost.
- The block may still not change behavior. Then `ab-rerun` says so, and the D5 question after item 6 (refactor-only groot) gets its data.

## Open Questions

- **Header text**: "Code navigation (groot MCP)" or no header (users paste under their own)? Recommendation: keep it; it makes the pasted block easy to find and remove.
- **Imperative strength**: "use them ... instead of" or "always use"? Recommendation: keep "use ... instead of"; a stronger word is a later change if `ab-rerun` shows low use.
- **Both `+instr` arms in `ab-rerun`, or only `rich+groot+instr`?** Recommendation: both in the small rerun; `rich+groot+instr` is the user's real setup, `plain+groot+instr` the common one.
