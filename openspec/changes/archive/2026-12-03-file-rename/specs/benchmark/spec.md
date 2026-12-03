## ADDED Requirements

### Requirement: File move A/B task
The A/B test SHALL have a task `hono-move-url` on the pinned hono clone: move `src/utils/url.ts` to `src/http/url.ts` and keep everything working. The prompt SHALL state the goal like a user would and SHALL NOT name a tool. The check SHALL pass only when: `src/utils/url.ts` does not exist and `src/http/url.ts` does; no source file under `src/` or `benchmarks/` imports the old path; the `./utils/url` entry of `jsr.json` points to the new file; `tsc -p tsconfig.build.json --noEmit` passes; and the url, hono and route-helper tests pass. The reference solution SHALL be a committed patch. The task SHALL run in the `plain` and `plain+groot+instr` arms, 5 repeats each, `sonnet`, Claude Code; spend needs the user's OK.

#### Scenario: Old import left
- **WHEN** an agent moves the file but leaves `benchmarks/query-param/src/bench.mts` importing `../../../src/utils/url`
- **THEN** the check fails and names that file

#### Scenario: Reference passes
- **WHEN** the reference patch is applied to a fresh copy
- **THEN** the check passes
