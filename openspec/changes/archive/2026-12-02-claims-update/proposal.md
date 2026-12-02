## Why

The README leads with "6x fewer tokens". That number is tool output only, not whole agent tasks. The A/B rerun (D5 item 6) measured whole tasks: groot helped on refactors and multi-site callers, and did nothing on small lookups. The README and the project context must say only what was measured.

## What Changes

- README: lead with refactors (`lsp_rename` edits only the real symbol and lists the text mentions it left; A/B numbers for click rename, tse rename and hono callers). Keep the smaller-output claim, labeled as tool output. No claim about small lookups. Keep it short, link to `docs/BENCHMARKS.md`.
- `docs/BENCHMARKS.md` "Rerun with instructions" and `docs/project-context.md` D5 item 6: the final `hono-get-callers` re-run (5/5 after the fix), campaign total $2.94.
- `docs/project-context.md`: record the user's decision (2026-12-02): keep all tools, lead with refactors in the README. The D5 open question "refactor-only?" is answered. §1 positioning gets the evidence-based wording.
- No code change, no tool change, no version bump.

## Impact

- Docs only. Spec `release`: the README requirement no longer asks for "caveats" in the README (they live in `docs/BENCHMARKS.md`).
