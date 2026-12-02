## Why

After `lsp_rename`, agents search for the old name by hand: 7 of 8 hono rename runs (comments, doc examples, test titles) and every click run (4 untyped `ctx.invoke` calls in `tests/test_commands.py`, which a Python server cannot link to the method). The search plus the follow-up edit cancelled the saved retry, so turns did not drop. The rename already says what it did not search (`not searched` lines); it does not say which text mentions it left. D5 item 4.

## What Changes

- `lsp_rename` (applied and dry run) lists the lines that still mention the old name as a whole word and were not edited: path, line, the trimmed source line.
- Bounded: at most 10 lines, each cut at 100 characters, then `+N more in M files`. The total count is always shown.
- The search is a plain text scan of the files the provider already claims (the `scanTree` that `openDependents` uses): no new dependency, no new tool, no new argument.
- Output only when there is something to list. The schema does not change.

## Capabilities

### New Capabilities

### Modified Capabilities
- `rename`: a new requirement "Text mentions not renamed" (output format, search rules, cap).

## Impact

- New `src/core/mentions.ts` (pure word search); `src/core/tool-core.ts` (`ToolContext.findMentions`); `src/tools/rename.ts`; `src/tools/format/rename.ts` (formatter); `src/core/dependents.ts` (share the word-regex helper).
- Tests: unit tests for the search and the formatter, new golden files, one TS and one Python fixture case.
