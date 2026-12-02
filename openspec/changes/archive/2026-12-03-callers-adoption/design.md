## Context

D6 item 1: find why agents chose `grep` over `lsp_references` in two `ab-rerun` tasks. Fix only on a clear cause, only in the guide or the instructions.

## Goals / Non-Goals

- Goal: decide fix or no fix from the saved transcripts, at $0.
- Non-goal: new runs, tool changes, per-language hints.

## Decisions

- No fix (evidence and reasons in `proposal.md`). The cause is not clear: 8 of 10 runs show no reason, and grep passed 9 of 10 at low cost.
- No re-run: the measure step applies "only if there is a fix".

## Decisions without the user

- Count click r4 (`pass_obj`) as an agent mistake, not a groot effect, as in BENCHMARKS.md.
- Keep the error-message idea out of this change (a tool change). Offered to the user as an option.

## Risks / Trade-offs

- 10 runs, one model, one client; the thinking text is empty, so intent is inferred from actions. A no-fix result can be revisited if the dogfood step (D6 item 0) shows the same pattern in real use.
