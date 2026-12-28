# Coding standards

Each rule says how it is checked. "Review" means the review in `/dev-ship`. No tool finds a break of a review rule, and older code still has some: the rule holds for each line you write or change.

## Modules

- Imports go one way: `shell` → `tools` → `core` → `lsp`. The full table is in `test/architecture.test.ts`; a new edge needs a reason. (architecture test)
- No cycles of value imports. (architecture test)
- Only `boot.ts` picks the providers. `core`, `lsp` and `tools` know their types only. (architecture test)
- `Bun.*`, `node:*` and `process` only in the runtime adapter, `src/runtime/`. (lint)
- `core`, `lsp`, `providers` and `tools` never read the working directory; the caller passes it. (architecture test)
- Names and syntax of a language only in `src/providers/` (a `LanguageProvider` or an `Engine`). (review)
- Time comes from the injected `Clock` where a module has one. (review)

## Errors and output

- stdout is only the answer. Logs go through the logger to stderr. (lint, shell tests)
- Answers are plain text, never raw LSP JSON. The text comes from pure functions: `tools/format/`, `shell/*format.ts`, `core/notes.ts`. (goldens)
- `ToolCore.run` never throws: a failure is `{ text, isError: true }`. (tests)
- An error says what failed and what to do next, in one or two lines. (goldens, review)
- A caught error is returned, logged, or has a comment that says why it is safe to drop. (review)
- After a cancel or a timeout, throw again. Never turn it into an empty answer. (review)
- An answer that is cut or not sure says so in a note. (goldens, review)
- Writes: check everything first, then write. A refusal writes nothing. (tests)

## Code

- No `any`, no `@ts-ignore`. A cast through `unknown` has a comment. (review)
- A limit or a timeout is a named constant with its unit (`_MS`, `_BYTES`) and its reason. (review)
- Comments say why, or what a caller cannot see. No plan labels (A5, D9) and no history. (review)
- A new function over 60 lines needs a reason. (review)

## Tests

- Test what users run: a core serves one command. After a write, or an edit by the test, the next command gets a new core (`test/command-core.ts`). (review)
- Core and LSP logic: the fake server in `test/fake-lsp/`. Real engines: a fixture in a temp copy. (review)
- Pin the engine when a golden depends on it. (review)
- Whole answers are goldens. `UPDATE_GOLDEN=1` rewrites them; then read the diff. (review)
- No small time limit in an assert. Wait for the event, use a clock from `test/lsp/fake-clock.ts`, or compare with the long wait that the code must beat. (review)
- The test timeout, 60 s, is set once, in the `test` script and in `ci.yml`. A test sets its own only when it needs more. (review)
- A bug fix comes with a test that failed before it. (review)
