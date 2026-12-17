# Design

## Context

A first version of this item (`check-dependents`) also checked the files that import a checked file: an import scanner, re-export chains and budgets, about 2,000 lines. It matched `tsc` on real projects, but a review found 5 bugs and more gaps (package entry files, `exports`, module augmentation below TypeScript 7). It copied part of `tsc`, which already does this in 0.25 s on TypeScript 7. The owner dropped it on 2026-12-17: groot stays a small navigation tool, and `check` says what it did not check.

## Decisions

1. **No importer check; one honest note.** Every answer that is not all failures ends with the importers note. Always, not only when importers exist: finding them is the part that was dropped.
2. **Batches.** Files are synced and checked in batches of the smallest open-file limit minus 2 (a server may hold other files open), so no document closes before its pull.
3. **One readiness wait per batch.** Below TypeScript 7 the cost per file was the readiness wait after each open (the server's 500 ms quiet time). Measured on a TS 6 copy of groot: 20 files 11.0 s before, 2.05 s after.
4. **`def --no-body`.** The target's symbol (the rule of `body`) gives ` (lines a-b)`; the signature lines come from a TS provider hook (`signatureLines`): from the name line until the round brackets opened there close, at most 10 lines, never past the symbol's end. An overload signature keeps its own range.
5. **`grep`.** A one-line TS/JS symbol with no symbol around it joins `top level`. CSS, HTML and JSON keep their headers (file-structure spec).

## Risks

- `def --no-body` on `const x = useCallback((e) => {`: the bracket of `useCallback(` stays open, so up to 10 body lines are printed. Watch in real use.
