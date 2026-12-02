## Context

- `GUIDE_LINES` in `src/guide.ts` feeds MCP `instructions`, the `groot_guide` prompt, the `groot://guide` resource and `skills/groot/SKILL.md`. Budget: 250 tokens (o200k); now 249. There is almost no room, so the new line must replace text, not add to it.
- Per-line cost now: first line 41, `lsp_references` line 38.
- `test/mcp/guide.test.ts` requires the words `limit`, `offset`, `snippets`, `enclosing function` and `rg` in the guide. `rg` comes from the tiny-repo sentence today.
- §1 Target: groot does not try to beat `rg`/`tsc` on tiny repos and must not add tricks to save tokens on tiny outputs. This change only changes wording; it adds no heuristic and no tiny-repo behavior.
- Evidence (D4): the agents behaved as if text search was enough on hono and click, which are not tiny.

## Goals / Non-Goals

**Goals:**
- The guide says when to use `lsp_references` in the words an agent uses for the task: "who calls X", "where is X used".
- The guide gives no reason to skip groot.
- Stay within the 250 budget.

**Non-Goals:**
- Triggers for the other tools (no evidence yet; `ab-rerun` will show).
- The instructions block for CLAUDE.md (item 3, `agent-instructions`).
- Changing tool descriptions or schemas (`always-load` and the schema budget are separate).

## Decisions

### 1. New `lsp_references` line (replaces the paging line)

Proposed text (31 + 40 tokens for the two edited lines, 8 fewer than now):

```
Use groot tools instead of grep or Read on medium and large repos: path aliases, barrel re-exports, overloaded names, multi-file renames.
...
To find who calls X or where X is used, call lsp_references: every use with its enclosing function in one call. grep needs extra reads for the names and can drop lines.
```

The sentence follows the D4 idea nearly word for word. "Can drop lines" is the transcript finding (grep missed aliased uses); it is true for the repos tested, not a general claim.

### 2. Drop the tiny-repo sentence, do not soften it

A softened version ("rg is fine for a quick one-file check") still invites `rg`. The guide already scopes groot to medium and large repos in its first sentence, which keeps §1 Target. The rule that rg is fine on tiny repos stays in `docs/project-context.md` and is not an agent instruction.

### 3. Paging text leaves the guide

`limit`, `offset` and `snippets` stay in the argument descriptions of `lsp_references` (in `tools/list`). The agent reads them when it has the tool. The guide test drops `limit`, `offset`, `snippets` and `rg`, and adds `lsp_references`, `who calls`.

### 4. Measure (in `ab-rerun`)

`lsp_references` calls on the callers tasks (was 0 of 20), then groot use rate overall.

## Decisions without the user

- Wording above; `SKILL.md` regenerated; guide test key-word list changed as in Decision 3. The budget stays at 250. The guide test also checks `where X is used` and that "tiny repos" is absent; comment above the `lsp_references` line renamed to "the callers trigger".

## Decisions by the user

- Drop the tiny-repo sentence completely, not softened (decided by the user). No open question remains.

## Risks / Trade-offs

- An agent on a tiny repo may now call groot where `rg` is cheaper. The cost is small (§1: some extra tokens are fine for precision) and §1 Target needs no guide sentence.
- Without paging text, an agent might not know it can page. The tool output says how many refs are left, and the args show `limit`/`offset`.
