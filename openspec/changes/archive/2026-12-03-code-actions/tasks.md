## 1. Baseline

- [x] 1.1 On the branch, before any code change, run `bun run verify`; save the test count (pass/skip/fail) — 921 pass, 9 skip, 0 fail

## 2. Capabilities and provider rules

- [x] 2.1 Declare `textDocument.codeAction` (literal kinds `""`, `quickfix`, `source`; `isPreferredSupport`, `dataSupport`, `resolveSupport: { properties: ["edit"] }`, no dynamic registration) in the client capabilities; parse `codeAction`, `codeActionKinds` and `codeActionResolve` in `src/lsp/caps.ts`; verify with new caps tests (`true`, object with kinds and resolve, missing)
- [x] 2.2 Add `importFixModule?(title)` to `LanguageProvider`; set it in the TS provider (`Add import from "m"`, `Update import from "m"`) and the Python provider (`from m import n`, `import m`); verify with unit tests on the S12 titles (the "Add all missing imports", "Add missing function declaration", "Change spelling" and `# pyright: ignore` titles give undefined)

## 3. Tool and output

- [x] 3.1 `src/tools/format/fix-imports.ts`: pure formatter (design.md Decision 7); verify with golden tests (applied, dry run, several candidates with the caps, removed, errors left, not supported, no import changes, notes)
- [x] 3.2 `src/tools/fix-imports.ts`: input checks, support check, names from diagnostics, candidates per name, the ambiguity rule, passes with write, events and sync, remove unused, rollback across passes (design.md Decisions 1-5); register it in `src/tools/index.ts`; verify `bun check` and the schema budget test (under 1,800)
- [x] 3.3 Error and safety tests with a fake server: an edit for another file (refused), a command-only action (not applied, no `executeCommand` sent), a server that answers `only` with other kinds (ignored), a concurrent edit before a pass (call refused, earlier passes undone), a write failure in pass 2 (files back to the text before the call)

## 4. Real engines

- [x] 4.1 TS fixture (ts-ls and tsgo): the S12 fixture with an alias, a barrel and the two-module `format`; verify the golden output (one-candidate names added, `format` and `parse` listed, `zeta` removed, two names from one module in one import) and that `format` is never written
- [x] 4.2 Python fixture (basedpyright): `slugify` added, `fmt` listed with two modules, the unused import kept with the "does not remove unused imports" line
- [x] 4.3 Java fixture (jdtls): the "not supported for Java" line, no file changed

## 5. Guide

- [x] 5.1 `src/guide.ts`: one guide line for `lsp_fix_imports` and one instructions-block line, within the current budgets after tightening other lines (270 and 150, no raise); regenerate `skills/groot/SKILL.md`, `skills/groot/agent-instructions.md` and the README block; verify the guide, block and sync tests

## 6. Measure and checks

- [x] 6.1 Add `vue` to the harness (`Repo`, SHA, `spikes/README.md` clone and install lines); clone and install it; verify `tsc --noEmit` and the prop tests pass on the clean pin — tsc clean (7 s), 28 prop tests pass
- [x] 6.2 Add task `vue-fix-imports` to `bench/ab/tasks.ts` with its setup patch, check and reference patch (`benchmark` spec), and the `imports` campaign; verify with `bench/ab/selftest.ts` that the reference passes, the setup-only copy fails, and a copy that imports `camelize` from `@vue/runtime-dom` fails — self-test 2 ok
- [x] 6.3 Run `lsp_fix_imports` on the task's two files in a copy (ts-ls, then tsgo); record added, listed and removed names, passes and time in design.md "Build findings"
- [x] 6.4 Dry-run the A/B plan (10 runs, estimate). Ask the user before any paid run (approved by the product owner; 10 runs, $0.85, no gain, no README claim); put the results in `docs/BENCHMARKS.md` after, and the README line only if the reading in design.md Decision 8 shows a gain
- [x] 6.5 Run `bun run verify`; verify it is green with the task 1.1 count plus the new tests — 942 pass, 10 skip, 0 fail
- [x] 6.6 Stop any LSP, JVM or Gradle process left by the test runs — none left; scratch vue copies removed

## 7. Follow-up: keep the file's indent

- [x] 7.1 ts-ls: answer `formattingOptions` per file with the file's indent unit (TS provider); verify with a real-server test that a 2-space multi-line import keeps its indent after an add and after remove-unused (fails without the fix)
- [x] 7.2 Record the tsgo style finding in design.md and for `tsgo-default` in docs/project-context.md
