## ADDED Requirements

### Requirement: One-call tasks
The benchmark SHALL include tasks for the one-call options, on the pinned hono and click clones:

- 33: body of `compose` from its call site in `src/hono-base.ts` (`lsp_definition` with `body`);
- 34: body and users of `mergePath` in `src/utils/url.ts` (`symbol_brief` with `body`);
- 35: body of `augment_usage_errors` from its call site in `src/click/core.py` (`lsp_definition` with `body`);
- 36: body of `Context.invoke`, addressed by name in `src/click/core.py` with no `line` (`lsp_definition` with `body`);
- 37 and 38: the functions that use `mergePath` (hono) and `augment_usage_errors` (click) (`lsp_references`).

Tasks 33-36 SHALL have a `groot-before` flow with the calls the agent needs without this change (the same groot call without `body`, plus a Read of the body's lines; for task 36 an `outline` first). Their baseline SHALL be `rg -n -w` and a Read by the bench's read rule. The baseline of tasks 37 and 38 SHALL be `git grep -n -p -w <name>`, which prints the enclosing function line of each hit. The tokens of these tasks SHALL be summed in a new summary key only.

The references flow SHALL page by the range in the answer's header, not by a fixed page size.

#### Scenario: Body saves a turn
- **WHEN** task 33 runs
- **THEN** its `groot` flow has 1 request in 1 turn, and its `groot-before` and `baseline` flows each have 2 requests in 2 turns

#### Scenario: Default page
- **WHEN** a references task has 69 refs
- **THEN** its `groot` flow has 1 request, because the default page is 100
