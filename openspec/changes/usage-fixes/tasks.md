## 1. Specs

- [ ] 1.1 Turn each "MODIFIED Requirements" note in `specs/*/spec.md` of this change into a full MODIFIED block: copy the whole requirement from `openspec/specs/<capability>/spec.md` and edit it; verify with `openspec validate usage-fixes --strict`

## 2. Outline ranges

- [ ] 2.1 Print `<line>-<end>  <entry>` for a multi-line symbol in `outlineText` (not for joined siblings, test entries unchanged); formatter unit tests cover a one-line symbol, a multi-line symbol, joined siblings, `--exports`
- [ ] 2.2 CSS group name without `(lines a-b)`; the CSS outline tests show `4-101  98 custom properties`
- [ ] 2.3 Regenerate the outline golden files and check the diff holds only the expected changes; `bun run test` passes

## 3. Lighter component outlines

- [ ] 3.1 Replace `FUNCTION_VALUE` with a bracket-counting scanner (design decision 3); unit tests: nested parentheses in a props type, a 30-line parameter list, a generic arrow, `async`, an object value, a call value, a member arrow
- [ ] 3.2 Add a fixture component `const Row = ({ a, b }: { onDone: (() => void) | undefined; … }) => { … }` with a hook value, a handler, a plain local and a JSX arrow; an integration test on both TS engines lists only the hook value and the handler under `function Row`
- [ ] 3.3 Group more than 10 direct `property` children of a `const`/`let`/`var` into `<n> properties` in `toNodes` (not with `keepLocals`); tests: 11 properties grouped, 10 not, an interface with 20 properties not grouped, `--depth 3` lists them, `groot at` on a property line still names the property

## 4. Shell

- [ ] 4.1 `brief` reads its arguments like `def` (several names, each with an optional place); shell tests: two names give two answers, one missing name gives its error and the other answer with the exit code `def` uses, `--body` applies to all
- [ ] 4.2 One-name error for `refs`, `impl`, `hover`, `rename` when the second argument is no place and no file; shell tests for `groot refs A B`; `groot refs A a.ts` with an existing file still works
- [ ] 4.3 Update `--help` usage of `brief`; the help test passes

## 5. Instructions and docs

- [ ] 5.1 Change the swap line and the `outline` line in `src/guide.ts`; run `node dist/groot.js instructions > skills/groot/shell-instructions.md` after a build and paste the block into `CLAUDE.md`; the copy test and the block budget test pass
- [ ] 5.2 `docs/project-context.md`: record the rescan numbers (from proposal.md "Why") and the item `usage-fixes` where the current build order is named; README only if it shows an outline example
- [ ] 5.3 Version 0.11.0 in `package.json` (and the changelog, if the repo has one)

## 6. Verify

- [ ] 6.1 `FORCE_COLOR=1 bun run verify` is green
- [ ] 6.2 Dogfood on `~/@Projects/github.com/apyrkh/getede/apps/mobile/src/app/components/` (read-only): `node dist/groot.js outline ItemRow.tsx`, `SheetParts.tsx`, `EditSheet.tsx` show ranges, no `var <param>` and no `<function>` lines under arrow components, and one `properties` line under `const styles`; `node dist/groot.js brief useToggleFocus useCompleteUndo` gives two answers. Put the before and after entry counts in the pull request text
