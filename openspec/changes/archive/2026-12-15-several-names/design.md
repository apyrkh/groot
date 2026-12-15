# Design

## Context

See proposal.md for the evidence. Today in `src/shell/shell.ts`:

- `def` and `brief` read their arguments with `nameGroups` and answer each group with `named(…)`, one after another on one core, then `combine` the outputs.
- `refs`, `impl` and `hover` (with a place) use the one-name path `one(tool, args, twin)`: `rest[0]` is the name, `rest[1]` an optional place. `hover` without a place calls `named` and prints a `<name> → <file>:<line>` line first.
- `ONE_TARGET` holds `refs`, `impl`, `hover`, `rename`; a second argument that is no place by its text and no file gives the error `oneNameOnly`.
- `offsetWithSeveralNames()` names only `groot def`.

The non-goal "several names for `refs`, `impl`, `hover`, `rename`" in `usage-fixes` (design, 2026-12-12) said that paging and write flags are per target. A sprint of the second usage project (2026-12-15) shows that agents expect the `def` form anyway; the owner chose one rule for all reading commands. Only `rename` keeps one name.

## Goals / Non-Goals

**Goals:** `refs`, `impl` and `hover` accept what `def` and `brief` accept, with the same argument rule, joining and exit codes. Each name answers exactly as a call with that one name answers today.

**Non-Goals:** several names for `rename`; paging across several names; a change of the instructions block.

## Decisions

1. **One loop for the reading commands.** A helper runs `nameGroups`, rejects a stray place, rejects `--offset` with more than one group, then answers each group with `named(…)` and `combine`s the outputs. `def`, `brief`, `refs`, `impl` and `hover` all use it, each with its own per-target call. The `one` helper goes away. Alternative: three more copies of the loop that `def` and `brief` already copy.
2. **Per-command flags of `named`, unchanged.** `refs`: worktree twins on, as today. `impl`: as today (no twins, declaration first off). `hover`: with a place, the hover text alone and the extra servers asked; without, the `<name> → <file>:<line>` line first. File hint (`; for the file, write ./a.ts`) on for all, as `def` and `brief`: with the text-only rule a bare file name is now a name, so the hint is needed.
3. **Text-only place rule.** A bare file name after a name becomes a name, as in `def`. This drops the disk check for these three commands and keeps one rule for every reading command. Alternative: keep the disk check for the second argument only: two rules for the same argument shape.
4. **Offset error names the command.** `offsetWithSeveralNames(cmd)` prints `--offset pages the targets of one name; give one name: groot <cmd> <name> --offset N`. For `def` the text stays the same.
5. **`ONE_TARGET` keeps only `rename`.** Its one-name check and error text stay.

## Decisions without the user

The scope (refs, impl, hover; rename stays one name) is the owner's choice of 2026-12-15. Decisions 1-5 were made by Claude as product owner. None changes a locked decision: shell only, TS/JS only, never guess, declaration first all stay.

Made while building (2026-12-15):

- **README.** The README command list is a copy of the instructions block, which stays unchanged (proposal). So the several-names form is a new "Several names" bullet under "How it works", not a change of those command lines.
- **Help.** The argument-rule line names `def, impl, refs, hover and brief`. The help lines of `refs`, `impl` and `hover` use the short form `[<name> …]`, as the `def` and `brief` lines do; the `COMMANDS` usage lines use the full form `[<name> [<place>] …]`.
- **Hover per name.** In one `hover` call each name decides by its own place: a name with a place gets the hover text alone (extra servers asked), a name without gets the `<name> → <file>:<line>` line first.
- **Error golden.** The case `refs a b.ts c` (a usage error by argument count before) became `refs a src/a.ts src/b.ts` (a stray place), plus `refs a b --offset 5` and `impl a b --offset 5`.
- **Old tests.** Tests that used `refs get a.ts` or `refs greet greet.ts` as a place now write `./a.ts`, or check the new answer (the `./greet.ts` hint).

## Risks / Trade-offs

- [An agent wrote `groot refs load a.ts` and got an answer before] → now it gets an error for `a.ts` that shows the `./a.ts` form. Alpha: a break is fine (owner rule). `def` has had this rule since it took several names.
- [Several large answers in one call] → each answer keeps its own cap and cut note, as `def` with several names.
- [The shared loop changes `def` and `brief`] → their existing shell tests and goldens must pass unchanged.
