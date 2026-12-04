## MODIFIED Requirements

### Requirement: Import fix A/B task
This task is a historical record: `lsp_fix_imports` was removed in v0.7 (change `fix-imports-verdict`), so the task and its results stay only as the data behind that verdict, and no campaign other than `imports` SHALL run it. The A/B harness SHALL know a pinned `vuejs/core` clone (`vue`, SHA `ce70d74e973e9a0e48af3d828955d592a0dfb979`, installed with the repo's pnpm version, `--frozen-lockfile --ignore-scripts`), set up like the other pinned repos. The A/B test SHALL keep a task `vue-fix-imports` on it. Its setup SHALL commit a code move: in `packages/runtime-core/src`, the prop validation code of `componentProps.ts` (from `function getType` to the end of the file) moves to a new file `componentPropsValidation.ts`, `validateProps` and the type `PropConstructor` become exported, and no import is added or removed anywhere. The prompt SHALL state the goal like a user would and SHALL NOT name a tool: "I moved the prop validation code (`validateProps` and the functions it uses) from `packages/runtime-core/src/componentProps.ts` to the new file `packages/runtime-core/src/componentPropsValidation.ts`, but I did not fix the imports. Fix the imports in both files so that `pnpm check` passes. Do not change any other code." The check SHALL pass only when:
- `tsc --noEmit` on the root `tsconfig.json` passes (this includes `noUnusedLocals`);
- only those two files changed, and in both, the text without import declarations equals the setup text;
- every import of `componentPropsValidation.ts` is from `@vue/shared`, `@vue/reactivity` or a relative path inside `packages/runtime-core/src` (no `@vue/runtime-dom`, `@vue/runtime-test`, `@vue/vue`, `vue`, `@vue/runtime-core` or other package);
- the prop tests pass (`vitest run packages/runtime-core/__tests__/componentProps.spec.ts`).
The reference solution SHALL be a committed patch. The task SHALL run in the `plain` and `plain+groot+instr` arms, 5 repeats each, `sonnet`, Claude Code, in its own campaign; spend needs the user's OK. The report SHALL give the groot use rate, then turns, tool calls, tokens, $ and wall time, then the pass rate as a guard.

#### Scenario: Wrong module picked
- **WHEN** an agent imports `camelize` from `@vue/runtime-dom` in the new file
- **THEN** the check fails and names that import

#### Scenario: Code changed
- **WHEN** an agent also changes a line of `validateProp`
- **THEN** the check fails and names the file

#### Scenario: Reference passes
- **WHEN** the reference patch is applied to a fresh copy after the setup
- **THEN** the check passes, and a copy with only the setup fails
