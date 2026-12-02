## Decisions from the user (2026-12-02)

- README says only what was measured and leads with refactors.
- The "smaller tool output" claim stays, labeled as tool output, not whole agent tasks.
- No claim of savings on small lookups (none measured).
- All tools stay (no refactor-only).
- README stays short: no plan labels, no benchmark caveats; numbers via a link.

## Decisions without the user

- Numbers are copied from `docs/BENCHMARKS.md` "Rerun with instructions" (medians, 5 runs per cell), not rounded beyond the table: click rename $0.14 to $0.09 and tokens 281k to 179k (-36%); tse rename turns 7 to 4; hono callers tokens 100k to 71k (-29%) and pass 5/5 vs 3/5.
- The tool-output table stays in the README under a heading that says "tool output". Its caveat sentence is cut to a link.
- "Why groot" keeps the non-token bullets (grep false positives, speed, addressing); the "Fewer tokens" bullet becomes "Smaller tool output".
