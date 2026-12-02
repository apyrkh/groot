## Context

- Harness: `bench/ab/` (`tasks.ts`, `checks/answer.ts` with `checkNames` / `checkNumber` / `checkMentions`, `checks/scripts.ts`, `workspace.ts`, `run.ts`). Each run is `claude -p` in a fresh copy-on-write copy of a pinned clone in `spikes/.cache/`. `checkNames` passes only on the exact set of names (extra names fail); it reads the first identifier of each answer line and skips paths.
- Pinned clones present and clean: hono `717dc17`, typescript-eslint `9049731`, click `08b803c`, mockito `32938e6` (tag `v5.25.0`, used by `bench/tokens.ts` tasks 31-32). The A/B harness knows only hono, tse and click today.
- Full run baselines (`sonnet`, effort `medium`): `plain` passed 37/40. The only real plain fails were `hono-callers` 3/5 (a `grep -v test` filter dropped a line) and `hono-rename` 4/5 (`sed \b` on macOS). So tasks that make text search filter many hits are the ones that separate the arms.
- groot arms in a run copy: the copy's path is new each run, so jdtls has no warm cache and imports the Gradle build first (about 2 min on mockito; groot answers "importing, repeat in 30 s").
- Paid runs need the user's OK. This change writes the tasks and the pilot plan; the main session runs the pilot after the OK.

## Goals / Non-Goals

**Goals:**
- 3-4 tasks where `plain` passes at most 3 of 5, with automatic checks and a self-test.
- One Java task on mockito.
- A reusable `noisy` preset for `ab-rerun`.

**Non-Goals:**
- The A/B comparison itself (that is `ab-rerun`, item 6), the rich arm in the pilot, a second model.
- Changing groot's tools.

## Decisions

### 1. The candidates (checked on the pinned clones with `rg`)

Prompts state the goal like a user and never name a tool. `ANSWER` = "End your reply with a line `ANSWER:` and then the answer, one item per line." (as today). Expected answers come from reading the code; task 2.1 confirms each with groot's `lsp_references` and by hand.

1. **`hono-get-callers`** (TS, common method name).
   - Symbol: `Context.get` (`src/context.ts:576`, an arrow-function property).
   - Prompt: "Which functions in `src/` (not tests) call the `get` method of `Context` in `src/context.ts`? For a call inside a nested function, name the outer named function. ANSWER"
   - Noise: 277 `.get(` lines in `src` outside tests (`app.get` 76, `headers.get`, `Map.get` and more). Receivers are `c` and `ctx`; three `c.get(` hits are JSDoc examples.
   - Expected: `timing`, `setMetric`, `startTime`, `endTime` (`middleware/timing/timing.ts`), `NONCE` (`middleware/secure-headers/secure-headers.ts`, receiver `ctx`, which a `c\.get` search misses).
   - Check: `checkNames`, exact set.
2. **`click-invoke-callers`** (Python, overloads + same name in several classes).
   - Symbol: `Context.invoke` (`src/click/core.py:877`, two `@overload`s and the body at 884).
   - Prompt: "Which functions or methods in `src/click` call `Context.invoke`? Give qualified names (`Class.method`); for a call inside a nested function, name the outer function. ANSWER"
   - Noise: `invoke` is also `Command.invoke`, `Group.invoke` and `CliRunner.invoke`; 12 `.invoke(` calls in `src/click`, 7 of them on a `Context`; `self.invoke(...)` means `Context.invoke` in `Context.forward` and `Command.invoke` in `Command.main`; a docstring in `make_pass_decorator` has an example call.
   - Expected: `Context.forward`, `Command.invoke`, `Group.invoke`, `make_pass_decorator`, `pass_meta_key`. Trap: `Command.main` (calls `Command.invoke`).
   - Check: `checkNames`, exact set. groot: `ctx` is typed in all five places, so basedpyright resolves them (unlike the untyped test callers of `click-rename`).
3. **`mockito-mock-answer`** (Java, overloads).
   - Symbol: `Mockito.mock(Class<T>, Answer)` (`mockito-core/src/main/java/org/mockito/Mockito.java:2300`), one of 9 `mock` overloads.
   - Prompt: "Which test classes in `mockito-core/src/test` call `Mockito.mock` with a default answer, the overload `mock(Class<T>, Answer)`? Include calls through static imports; ignore the other `mock` overloads. Give the class names. ANSWER"
   - Noise: 736 `mock(` calls in 175 test files. The second argument decides the overload: `RETURNS_DEEP_STUBS`, `CALLS_REAL_METHODS`, `delegatesTo(...)` and `Answer` variables are this overload; `withSettings()...`, a `MockSettings` variable or a string are not; one call is commented out.
   - Expected: about 18 classes (an `rg` estimate); the exact set comes from `lsp_references` and a hand review (task 2.1).
   - Check: `checkNames` on top-level class names, exact set.
4. **`tse-typename-rename`** (TS, cross-package rename with a same-named function).
   - Symbol: `getTypeName` (`packages/type-utils/src/getTypeName.ts:9`), used in 7 `eslint-plugin` rules and the `type-utils` test.
   - Prompt: "Rename `getTypeName` from `packages/type-utils` to `getTypeNameOf` in all packages."
   - Noise: `packages/website/src/components/ast/utils.ts` has its own `getTypeName` (used in `DataRenderer.tsx`), so a repo-wide `sed` breaks the website.
   - Check: a script like `checkTseRename`: no word `getTypeName` left in `type-utils` and `eslint-plugin`; `type-utils` exports `getTypeNameOf`; each file uses the new name as often as the old one; no syntax errors in changed files; `packages/website` unchanged.
5. **`hono-static-callers`** (TS, aliased imports; reserve, likely too easy).
   - Symbol: `serveStatic` (`src/middleware/serve-static/index.ts:38`).
   - Prompt: "Which files in `src/` (not tests) call the `serveStatic` defined in `src/middleware/serve-static/index.ts`, under any name? ANSWER"
   - Noise: 51 `serveStatic` hits in 13 files; the Bun, Deno and Cloudflare Workers adapters import it as `baseServeStatic` and export their own `serveStatic` (with an inner `serveStatic` function); Cloudflare Pages has another one; the Workers module re-exports `module as serveStatic`.
   - Expected: `src/adapter/bun/serve-static.ts`, `src/adapter/deno/serve-static.ts`, `src/adapter/cloudflare-workers/serve-static.ts`.
   - Check: a new pure `checkPaths` (exact set of repo-relative paths; `checkNames` skips paths). Kept in the pilot because a candidate costs about $0.25-0.50; the import path makes it easy, so it is the first to drop.

Not chosen: the `createProgram` alias in typescript-eslint (16 mentions, one `rg` for both names finds all); `Referencer.close` vs `ScopeBase.close` (receivers tell them apart); `Context.header` in hono (about 15 callers, many anonymous, a hard answer to check).

### 2. Pilot rule

- `plain` arm only, 5 repeats per candidate, `sonnet`, effort `medium` (as the full run). A candidate counts when it passes at most 3 of 5 (60%; 4 of 5 is 80%, above "about 70%").
- Keep 3-4: all that count, lowest pass rate first, the Java task first if it counts. More than 4: keep the 4 lowest. Fewer than 3: stop and ask (Open Questions).
- One `plain+groot` run per candidate as a sanity check that groot can answer it (not a pass rule; reported).
- Every fail is read by hand, as in the full run: a wrong check is fixed, not counted.

### 3. Harness changes

- `workspace.ts`: `mockito` in `Repo` and `SHAS`.
- `arms.ts` `mcpConfig`: in groot arms, pass `GROOT_JAVA_HOME` (and `GROOT_JDTLS_PATH` if set) from the harness env, as for the Python server; `run.ts` stops before the first Java run in a groot arm if jdtls is missing.
- `tasks.ts`: the five candidates; `checks/answer.ts`: `checkPaths`; `checks/scripts.ts`: `checkTseTypeNameRename`; `ref/`: answers and one patch.
- Presets: `noisy-pilot` (the five, `cap` $6, `perRunCap` $1.5); after the pilot, `noisy` with the kept tasks for `ab-rerun`. Dropped candidates are removed from `tasks.ts`; their pilot numbers stay in `docs/BENCHMARKS.md` and the results JSON.

### 4. Pilot spend (needs the user's OK; the main session runs it)

- Runs: 25 `plain` (5 × 5) + 5 `plain+groot` (1 × 5) = 30.
- Cost: find tasks cost $0.03-0.05 per run in the full run; noisy tasks need more reads, so about $0.05-0.15 (TS, Python) and $0.10-0.30 (mockito). Estimate $2.5-4.5 API-equivalent; campaign cap $6.
- Time: about 45-75 minutes (one cold jdtls import in the Java groot run).
- Commands: `bun bench/ab/run.ts --dry-run --campaign noisy-pilot --arms plain --repeats 5`, then the same without `--dry-run`, then `--arms plain+groot --repeats 1` on the same campaign (one ledger, one cap).

## Decisions without the user

- The five candidates, prompts and checks above; `getTypeNameOf` as the new name (no symbol of that name in the repo).
- The pilot reading "at most 3 of 5"; `plain` only; one groot sanity run each; cap $6.
- `checkPaths` as a new check, because file answers cannot use `checkNames`.

## Ground truth (task 2.1, checked with `bench/ab/truth.ts`)

- `hono-get-callers`, `click-invoke-callers`, `hono-static-callers`: `lsp_references` gives exactly the expected sets of Decision 1. One display quirk: for `Context.get` in `setMetric`, groot names the enclosing function `metrics` (the local const); the expected name stays `setMetric`.
- `mockito-mock-answer`: 21 test classes (20 from `lsp_references`, plus `ThreadLocalTest`, found by all 5 pilot runs: two `mock(X.class, RETURNS_MOCKS)` calls inside lambdas passed to `catchThrowableOfType`, which the ground-truth query missed) in `mockito-core/src/test`, not about 18 (list in `ref/mockito-mock-answer.answer.txt`). `lsp_references` also returns Javadoc `{@link Mockito#mock(Class, Answer)}` hits in `Mockito.java` and `ReturnsSmartNulls.java` (main code, out of scope) and one test class in another module (`mockito-integration-tests/java-21-tests`, `DeepStubReturnsEnumJava21Test`), which the prompt scope (`mockito-core/src/test`) excludes. An `rg` check for other second arguments found only `withSettings()` and a string name (other overloads). The prompt's "Give the class names" is read by `checkNames` also with `.java` suffix (added).
- `tse-typename-rename`: `packages/type-utils/src/index.ts` has `export * from './getTypeName'` (a module path); the check ignores string contents, so the file name may stay.

## Risks / Trade-offs

- 5 runs is a small sample: a 3/5 task may be 4/5 next time. The rule is about filtering out easy tasks, not about a precise rate; `ab-rerun` repeats them.
- Long exact answer sets (mockito, about 18 names) are hard for every arm, groot included (paging, the cold import). The sanity run shows whether groot can answer it at all.
- Java groot runs start cold (no jdtls cache in a fresh copy), which adds wall time and maybe a "repeat in 30 s" turn. That is not a user's steady state.
- jdtls writes `.project`, `.classpath`, `.settings/`, `bin/` into the copy; harmless for answer checks, and the copy is deleted after the run.
- The Gradle import needs the dependencies in the local Gradle cache (filled by S7b); without network a cold cache fails the import. The harness checks this in the dry run.

## Open Questions

- **Pilot spend: OK to run 30 runs, cap $6 (estimate $2.5-4.5)?** Recommendation: yes; it is the only way to apply the "below 70%" rule.
- **Keep the 5 groot sanity runs (about $0.5-1 of the cap)?** Recommendation: yes; a task groot cannot answer would waste `ab-rerun` money.
- **Fewer than 3 candidates qualify?** Recommendation: widen the scope of the passing find tasks (tests included, a longer answer set) and run a second pilot round of at most $3, after a new OK; do not raise the 70% bar.
- **Cold jdtls in Java groot runs (for `ab-rerun`, not this pilot)?** Recommendation: warm the jdtls cache per run before the agent starts (outside the measured time), so the run matches a user's steady state; decide in `ab-rerun`.
