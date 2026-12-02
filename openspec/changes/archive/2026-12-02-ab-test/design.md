## Context

See proposal.md for why. Current state that shapes the design:

- `bench/tokens.ts` scripts both flows and counts with `gpt-tokenizer`; it never runs a model. `bench/client.ts` has the repo root and the built server path (`dist/cli.js`), which the harness reuses.
- The pinned clones live in `spikes/.cache/` (hono `717dc17`, tse `9049731`, click `08b803c`; mockito is optional and not used). hono and tse have `node_modules` installed; `vitest` and `tsc` run offline (hono `url.test.ts`: 0.2 s; `tsc -p tsconfig.build.json --noEmit`: 1.4 s).
- click needs Python 3.11+. The system Python is 3.9 and has no `pytest`; `uv` and a uv-managed Python 3.11 are present.
- The clones sit inside the groot repo, so an agent started there would read groot's own `CLAUDE.md` from the parent folder. Runs must use copies elsewhere.
- Claude Code 2.1.334 is installed (`claude -p`, `--output-format stream-json`, `--mcp-config`, `--strict-mcp-config`, `--setting-sources`, `--settings`, `--disable-slash-commands`, `--append-system-prompt`, `--max-budget-usd`, `--effort`, `--model`, `--permission-mode`, `--permission-prompts`, `--disallowedTools`, `--no-session-persistence`). There is no `--max-turns` flag in this version. This version has no Grep or Glob tool: the agent searches through Bash.
- The user's own setup has a global CLAUDE.md, hooks, two plugins, skills and a user MCP server; the login also brings claude.ai connectors. All of these must stay out of the runs.

## Goals / Non-Goals

**Goals:**

- Real agent sessions, four arms, two baselines that are never mixed.
- Correctness first; then turns, tool calls, tokens, $ and time, with the spread over repeats.
- Isolation from the user's setup that is checked on every run, without touching the user's login or config.
- Spend that cannot pass a cap, a dry run that spends nothing, and a pilot under $5.

**Non-Goals:**

- The full run (it waits for the user's OK on spend), and any change to §1 or the D4 decision.
- Codex CLI (optional later; the task and check parts are agent-neutral, so a second runner can be added).
- Java tasks, changes to `src/`, the tool contract or the scripted bench.
- Grading answers with a model (every check is a script).

## Decisions

### 1. Where it lives

`bench/ab/`: `run.ts` (CLI: `--campaign`, `--tasks`, `--arms`, `--repeats`, `--model`, `--effort`, `--cap`, `--per-run-cap`, `--dry-run`, `--self-test`, `--probe`, `--confirm-spend`), `tasks.ts` (task list), `checks/` (one small check per task), `ref/` (reference answers and patches), `rich-guidance.md` (the rich text), `stream.ts` (pure: parse the JSON stream into metrics), `report.ts` (pure: aggregate). Raw output goes to `bench/ab/runs/` (git-ignored); the aggregate goes to `bench/results/ab-<campaign>.json`. Unit tests for the pure parts go to `test/bench/`, like `completeness.test.ts`. Reused: `repoRoot` and `cliPath` from `bench/client.ts`, the pinned SHAs from the `spikes/README.md` table (the harness checks them like `tokens.ts` does).

Alternative: extend `bench/tokens.ts`. Rejected: it is a deterministic script with no model and no cost; mixing the two would make every `tokens.ts` run depend on a login and money.

### 2. Arms

| arm | MCP | guidance | `rg` / `fd` in the shell |
|---|---|---|---|
| `plain` | none | none | hidden |
| `plain+groot` | groot | groot's own MCP instructions only | hidden |
| `rich` | none | `rich-guidance.md` | yes |
| `rich+groot` | groot | `rich-guidance.md` + groot's MCP instructions | yes |

- `rich-guidance.md` is a short generic text (about 10 lines): search with `rg -n -w <name>`, `rg -l`, `-g '*.ts'`, `-t py`; list files with `fd`; read only the needed line range; prefer one precise search over many reads. It does not name groot and is not a copy of the user's private instructions. It goes in through `--append-system-prompt`.
- `rg` and `fd` are hidden in `plain` arms by a folder put first on `PATH` that holds two scripts, `rg` and `fd`, which print `command not found` and exit 127. Most users have `grep` and `find` only; Claude Code's own internal tools are not affected (they do not use `PATH`).
- groot runs as `node <repo>/dist/cli.js` with `GROOT_LOG=error`, built from the same commit for all runs; the commit and version go into the results.
- groot's guide reaches the model as MCP server instructions (checked: it is in the first request, in a message after the system prompt). Nothing else tells the agent to use groot.

### 3. Isolation (verified on 2026-12-02 with no model call)

Command per run (cwd = the fresh copy, stdin `/dev/null`):

```
claude -p "<task prompt>" --output-format stream-json --verbose --no-session-persistence
  --model <m> --effort <e>
  --setting-sources project,local --settings <harness settings JSON>
  --strict-mcp-config --mcp-config <arm MCP JSON: groot, or {"mcpServers":{}}>
  --disable-slash-commands --disallowedTools WebFetch WebSearch
  --permission-mode acceptEdits --allowedTools Bash mcp__groot --permission-prompts none
  --max-budget-usd <per-run cap>
  [--append-system-prompt "<rich-guidance.md>"]          # rich arms only
env: CLAUDE_CODE_DISABLE_AUTO_MEMORY=1  ENABLE_CLAUDEAI_MCP_SERVERS=false  DISABLE_AUTOUPDATER=1
     [PATH=<shim dir>:$PATH]                              # plain arms only
```

Harness settings JSON: `{"sandbox":{"enabled":true},"autoMemoryEnabled":false}`.

How it was checked: a scratch script (not committed; it becomes `--probe`) started a local fake Anthropic API that records each request body (no headers) and answers with an error, and ran `claude -p` against it with `ANTHROPIC_BASE_URL` set to it, a dummy `ANTHROPIC_API_KEY`, and `HTTPS_PROXY` pointed at a closed port, so no request could reach a real model. Results:

- Control (no flags): the first request held the user's global CLAUDE.md text, an auto-memory section and a SessionStart hook ran; the start event listed the user's plugins, 58 skills and the user MCP server. So the probe can see a leak.
- `--safe-mode`: no CLAUDE.md, memory or hooks, but it also dropped the `--mcp-config` server (no groot) and still listed a user plugin. Rejected.
- `--bare`: clean, but only Bash, Read and Edit, and it allows API-key auth only (no login). Not what a real user runs. Rejected.
- The command above (groot arm, rich text, `sonnet`): no user CLAUDE.md, no memory section, no hooks, no skills or slash commands, no user plugin (only Claude Code's built-in ones, the same in all arms), MCP servers = groot only (connected, 9 tools), the rich text present, sandbox on, model `claude-sonnet-5-5`. The plain-arm variant: no MCP server, 19 tools, no rich text.
- Not reachable by the probe: claude.ai connectors. They load only with the real login (the probe used a dummy key), and the fake API blocks their fetch. `ENABLE_CLAUDEAI_MCP_SERVERS=false` and `--strict-mcp-config` are set, and every real run checks the start event's MCP server list and tool names against its arm (Decision 7); a mismatch stops the run as `invalid` after at most one model request.
- The user's login is used as it is: no temp `HOME` or `CLAUDE_CONFIG_DIR` (a copy of the credentials could break the user's token refresh), no new token, no change to any config file. The probe left one empty auto-memory folder from the control runs, which was removed.
- Not isolated: the git user name from the user's git config appears in Claude Code's git status block (it was not cleared by `GIT_CONFIG_GLOBAL`). It is the same in all arms and stays in the raw transcripts, which are not committed.

### 4. Permissions and safety

Headless runs cannot answer prompts. `acceptEdits` allows file edits in the copy, `--allowedTools Bash mcp__groot` allows the shell and groot, and `--permission-prompts none` denies anything else instead of hanging. The sandbox (`sandbox.enabled`, shown as on in the start event) keeps shell writes inside the copy and blocks the shell's network. The result event's permission denials are recorded per run; a run with denials is flagged in the report (not dropped: a denial is part of what the agent did). WebFetch and WebSearch are off in all arms: the tasks are local, and web answers would add noise.

If the pilot shows that the sandbox blocks a needed tool (for example `vitest` or `pytest` that the agent runs on its own), the fallback is `bypassPermissions` without the sandbox inside the throw-away copy. That weakens safety, so it is not chosen by the harness: the build stops and asks.

### 5. Run workspace

Per run: an APFS copy-on-write copy (`cp -c -R`) of the pinned clone, `node_modules` included, into a new `mkdtemp` folder under the system temp dir (not under the home folder, no `CLAUDE.md` or `AGENTS.md` in any parent; the harness checks this). The copy is a git repo at the pinned commit with a clean tree; a task's setup step (a bug patch) is applied and committed there, so `git diff` after the run shows only the agent's work. After the run: the check runs on the copy, `git diff` is saved with the raw stream, leftover processes started from the copy are stopped, and the copy is deleted. Each run starts groot and its language server cold, as a first session in a repo does.

### 6. Tasks and checks

Prompts state the goal like a user would, name the repo-relative file where a user would, and never name a tool. Find and explain tasks end with: "End your reply with a line `ANSWER:` and then the answer, one item per line." Each task has a reference solution in `bench/ab/ref/`.

| id | repo | kind | prompt (short) | check |
|---|---|---|---|---|
| `hono-callers` | hono | find (same name twice) | Which functions in `src/` (not tests) call the `mergePath` defined in `src/utils/url.ts`? | `ANSWER` names = {`basePath`, `mount`, `#addRoute`, `request`}, all in `src/hono-base.ts` (`#` and `this.` ignored); fail on any extra name, and on `src/client/` (it has its own `mergePath`) |
| `hono-rename` | hono | refactor (same name twice) | Rename the `mergePath` in `src/utils/url.ts` to `joinPaths` everywhere it is used; keep behavior. | `src/utils/url.ts` exports `joinPaths`; `mergePath` is left only in comment lines of `url.ts`, `url.test.ts`, `hono-base.ts`; `git diff --quiet -- src/client`; `tsc -p tsconfig.build.json --noEmit` and `vitest run` of `src/utils/url.test.ts`, `src/hono.test.ts`, `src/client/utils.test.ts` pass |
| `hono-fix` | hono | fix | Setup commits a one-line bug in `checkOptionalParameter` (`src/utils/url.ts`). Prompt gives only the symptom: an optional route parameter (`/api/animals/:type?`) no longer matches `/api/animals`. | `vitest run` of `src/utils/url.test.ts` and `src/hono.test.ts` passes; test files unchanged (`git diff --quiet -- '*.test.ts'`) |
| `tse-count` | tse | find (barrel re-export) | How many files in `packages/eslint-plugin/src/rules` call `getParserServices`? | `ANSWER` = `67` |
| `tse-rename` | tse | refactor (cross-package) | Rename `isTypeAnyType` from `packages/type-utils` to `isAnyType` in all packages. | no `isTypeAnyType` word left in `packages/` outside `CHANGELOG.md`; `packages/type-utils/src/predicates.ts` exports `isAnyType`; typecheck of `type-utils` and `eslint-plugin` passes (exact command fixed at build by the self-test) |
| `click-callers` | click | find (Python) | Which functions or methods call `augment_usage_errors`? Give qualified names. | `ANSWER` = {`Context.invoke`, `Parameter.handle_parse_result`} |
| `click-explain` | click | explain (Python) | When a required option is missing, which exception does click raise, and in which method? | `ANSWER` names `MissingParameter` and `Parameter.process_value` |
| `click-rename` | click | refactor (overloaded `invoke`) | Rename the method `Context.invoke` to `Context.run_command`, with all its callers. | an AST check: class `Context` has `run_command` and no `invoke`, `Command.invoke` and `Group.invoke` remain; the count of `runner.invoke(` in `tests/` is unchanged (that is `CliRunner.invoke`); `pytest tests` passes in the click venv |

Facts behind the expected answers, from the pinned clones: hono has two `mergePath` functions (`src/utils/url.ts`, used in `src/hono-base.ts` at lines 271, 401, 406, 409, 530; and `src/client/utils.ts`, used in `src/client/client.ts`), as bench task 9 already notes; `getParserServices` is called in 67 rule files (`rg -l`, and groot's task 29 answer); `augment_usage_errors` has 2 callers (task 38); `MissingParameter` is raised at `core.py:2815` in `Parameter.process_value`; `Context.invoke` has 11 `ctx.invoke(` calls in `src` and `tests` plus `self.invoke(` in `Context.forward` (`core.py:953`), while `self.invoke(ctx)` in `Command.main` (`core.py:1583`) and 487 `runner.invoke(` calls in `tests/` (`CliRunner.invoke`) belong to other classes.

Mix: 3 TS single-package (hono), 2 TS monorepo (tse), 3 Python (click); 4 find/explain, 1 fix, 3 refactor. 5 of 8 have a trap that text search falls into (same name twice, overloaded method, barrel re-export); 3 do not (`tse-count`, `click-explain`, `hono-fix`), so the test can also show where groot does not help.

The self-test (`--self-test`, no model) applies each task's setup to a copy, runs the check (must fail; for answer tasks, on an empty reply), applies the reference (answer or patch), and runs the check again (must pass). It also times each check.

The click venv: a one-time `uv venv --python 3.11` plus `uv pip install pytest` in `spikes/.cache/click-venv` (network once, written in `spikes/README.md`); the check runs `PYTHONPATH=src <venv>/bin/python -m pytest -q tests`. The agent's own shell has no such venv: in every arm, an agent that wants to run click's tests must find a way itself.

### 7. Metrics

`stream.ts` reads the stream-JSON lines:

- start event (`system/init`): model, Claude Code version, MCP servers with status, tool names, plugins, skills count, sandbox flag. Checked against the arm (Decision 3); a mismatch ends the run as `invalid`.
- each assistant message: its `tool_use` blocks. Tool calls are counted by name; `Bash` is split by the first word of the command (`rg`, `grep`, `fd`, `find`, `sed`, `cat`, `head`, `git`, `npx`, other); groot calls by tool; `ToolSearch` (Claude Code can defer MCP tools behind it) and `Agent` (subagents) are their own rows. Subagent calls (with a parent tool id) are counted and marked.
- the result event: `num_turns`, `duration_ms`, `total_cost_usd`, `usage` (input, output, cache creation, cache read), `subtype` (done, budget, error), permission denials, final text (for `ANSWER:`).
- one-call traces (design Decision 9 of `one-call-answers`): calls with `body: true`; a Read of a file right after an `lsp_definition` or `symbol_brief` on it; references pages per run.

Wall time is measured by the harness around the process. The run timeout is 15 minutes (no `--max-turns` exists); a timeout counts as a fail with stop reason `timeout`.

### 8. Budget cap, ledger and dry run

- A campaign (`pilot`, `full`) has a cap in $. The ledger (`bench/ab/runs/<campaign>/ledger.jsonl`, one line per run with its `total_cost_usd`) survives restarts.
- Before each run: `left = cap - spent - margin` (margin $0.30, about one large request). If `left <= 0`, stop. Else the run gets `--max-budget-usd min(perRunCap, left)`. Claude Code checks its budget between requests, so one run can pass its own cap by at most one request; the margin covers that, so the campaign stays under the cap.
- A run that ends on its budget is a fail with stop reason `budget`.
- `--dry-run`: checks the clones, builds groot, runs the self-test, lists every planned run (task, arm, repeat, model, full command, env changes) and prints the estimate; it never starts `claude`. `--probe`: the zero-cost isolation probe of Decision 3. The full campaign also needs `--confirm-spend`.

### 9. Repeats, order, model

- Pilot: tasks `hono-callers` and `hono-rename` (one answer check, one code check, on the real JS/TS project), 4 arms, 1 repeat, `sonnet`, effort `medium`, cap $5, per-run cap $1.50. 8 runs.
- Full (later, after the user's OK): 8 tasks × 4 arms × 5 repeats = 160 runs. 5 repeats give a median and a min-max spread at a cost the user can judge; more can be added per task where the spread is wide.
- Order: within each repeat, the task × arm list is shuffled with a fixed seed, so a slow API hour does not hit one arm only. One run at a time: parallel language servers would skew wall time.
- Effort is pinned (`medium`) for all arms, so a default change in Claude Code cannot differ between runs.

### 10. Report

`report.ts` writes, per campaign, `bench/results/ab-<campaign>.json` (runs without raw text, per-task and per-arm aggregates, versions, SHAs, date) and the `docs/BENCHMARKS.md` section: one table for the plain baseline (`plain` vs `plain+groot`) and one for the rich baseline (`rich` vs `rich+groot`), per task: pass k/n, then median (min-max) of $, turns, tool calls, input+cache tokens, output tokens, wall time; plus the tool mix (how often the groot arms used groot, `rg`, Read). No pooled number across baselines. Before the commit, the harness scans the JSON for the home path, the user name and the temp folder names, and fails if any is found.

### 11. Cost estimate

Prices (Anthropic API, 2026-11): `sonnet` (Claude Sonnet 5.5) $2 / $10 per M input / output, cache write about $2.50, cache read $0.10; `opus` (Claude Opus 5.5) $4 / $20, cache write about $5, cache read $0.20. Shape of a session, estimated: a prefix of about 15k tokens (system prompt and tool schemas; groot adds about 1.2k), cached after the first request.

- Find or explain task: about 8-12 requests, context up to about 30k → about 0.3M cache read, 40k cache write, 5k output → about $0.15-0.25 on `sonnet`.
- Refactor or fix task: about 20-40 requests, context up to about 80k → about 1.5M cache read, 100k cache write, 15k output → about $0.50-0.80 on `sonnet`.
- **Pilot** (4 find + 4 rename runs, `sonnet`): about $3, cap $5.
- **Full** (160 runs, half find/explain, half refactor/fix): about $65 on `sonnet` (likely range $40-100); about $130 on `opus` (likely range $80-200). The pilot's real costs replace these numbers before the full run: the dry run prints the projection from the pilot medians.
- Time: about 2-5 minutes per run; the full run takes about 6-12 hours, one run at a time, on power (not battery).
- `total_cost_usd` is what Claude Code reports. With a subscription login it is the API-equivalent figure, and the runs count against the plan's usage limits instead of a bill.

### 12. Docs and context

`docs/BENCHMARKS.md` gets a new section "Agent A/B test" (method, arms, isolation, tasks, pilot tables, caveats). `docs/project-context.md` D3 item 7 gets a "Built" status line (harness and pilot; the full run waits for the user). §1 and D4 do not change.

### Decided by the product owner on 2026-12-02

The user delegated product decisions for this item. The product owner gave this guidance, applied above:

- Use Claude Code CLI first (`claude -p`, JSON with usage); Codex is optional and later.
- Four arms: `plain`, `plain+groot`, `rich`, `rich+groot`. The rich text is generic and written in the repo, not a copy of the user's private instructions.
- Each run is isolated from the user's config (no user CLAUDE.md, memory, plugins, MCP servers), verified, without breaking auth; if that is not possible without touching the account setup, ask.
- Real agent tasks (find, explain, refactor, fix) on the pinned clones, each with an automatic check; 5-10 tasks; Java optional.
- Metrics: correctness first, then turns, tool calls, tokens, $ from the JSON, wall time; several repeats; median and spread.
- A hard budget cap and a dry run; this item builds only the harness, tasks, checks and a pilot (about 2 tasks × 4 arms × 1 repeat on `sonnet`, cap about $5). The full run waits for the user's OK on spend.
- Results in docs with no local paths or private data; raw transcripts out of git. §1 does not change; the D4 KPI decision stays with the user.
- Minimal and evidence-driven; reuse bench-v2 code where it fits.

### Decisions without the user

- The flag set of Decision 3 (chosen over `--safe-mode` and `--bare` on the probe's evidence), the env vars, and the per-run start-event check.
- Hiding `rg` and `fd` in plain arms with a `PATH` shim, and turning off WebFetch and WebSearch in all arms.
- `acceptEdits` + `Bash` + `mcp__groot` + sandbox + `--permission-prompts none`.
- The 8 tasks, their prompts and checks, the `ANSWER:` block, and the click venv for checks only.
- Effort `medium`; 15-minute run timeout; $0.30 margin; per-run cap $1.50 in the pilot; 5 repeats in the full plan; seeded shuffle; one run at a time.
- The pilot tasks (`hono-callers`, `hono-rename`).
- File layout under `bench/ab/` and the results file names.
- Made at build (2026-12-02):
  - `tse-rename` has no typecheck step. The tse clone has no offline typecheck: `packages/types` needs a generated `ast-spec` (a codegen step), and the workspace packages resolve each other through `dist/` folders that are not built, so `tsc -b` fails with about 1,600 errors on the untouched clone. The check uses script guards instead: no `isTypeAnyType` word left in `packages/` (outside `CHANGELOG.md`), `predicates.ts` exports `isAnyType`, every file that used the old name uses the new one at least as often, and every changed TS file parses with no syntax error.
  - `hono-callers` accepts `mergePath` as an optional extra name: `mergePath` calls itself for more than two parts, so naming it is not wrong. Answers may qualify a name (`HonoBase.request`); a `src/client/` path still fails.
  - `hono-fix` setup bug: `path.charCodeAt(path.length - 1) !== 63` becomes `path.length - 2` (an off-by-one), committed as "Update URL utilities" with a neutral `bench` identity.
  - The click venv also installs click itself with `--no-deps` (only for its package metadata: one click test reads the version); `PYTHONPATH=src` keeps the copy's code first.
  - Run folders are named `ab-run-<repo>-*` and the shim folder `ab-shim-*` under the system temp dir, so the agent's cwd and `PATH` do not name groot.
  - The harness clears `CLAUDE*` and `ANTHROPIC*` variables from its own env before it starts a run, so a parent Claude Code session (for example `CLAUDE_EFFORT`) cannot change a run.
  - After every run the harness compares `git status` of the groot repo and the pinned clones with the state before the campaign; any change stops the campaign.
  - The probe's fake API answers the first turn with one scripted Bash call (`rg`, `fd`, a write in the copy, `tsc`, `vitest` in a hono copy), so the probe also proves that `rg`/`fd` are hidden in plain arms and that the sandbox lets the agent run the project's tools.
  - After the pilot: the results JSON has a `caveats` list, written by hand after a campaign and kept when `--report` rebuilds the file (the pilot ran on battery; runs share the API prompt cache, so the first run with a new prompt prefix pays the cache write). No harness change for the cache: it moves $ by about $0.03-0.04 for such a run, not the token totals, and the shuffle and medians limit it. Biome now skips `bench/ab/runs/` (git-ignored): the pilot's run files made `bun run verify` fail.
  - After review: a run that ends with no result event (killed by the start-event check, a timeout or a crash) books its per-run cap in the ledger, not $0, so the campaign cap holds; a timed-out run is a fail and is not checked; a resume runs `invalid` runs again; a spawn error of `claude` ends the run as `invalid` instead of crashing the harness; an unknown `--campaign` name is an error (it no longer falls back to the pilot preset); answer checks read `Class.#method` and a list marker before a number.

## Risks / Trade-offs

- [LLM variance: 1 repeat in the pilot says nothing about groot] → The pilot checks the harness, isolation and cost only; the docs say so. The full run has 5 repeats with spread.
- [claude.ai connectors or a new Claude Code default leak into a run] → Start-event check on every run; `invalid` runs are not counted; the probe runs before each campaign.
- [The sandbox blocks a tool an agent needs] → Denials are recorded; if it breaks the pilot, the build stops and asks (Decision 4).
- [The agent runs out of budget or time on refactors] → Counted as a fail with its stop reason, in all arms alike; the per-run cap is set from pilot data before the full run.
- [Claude Code changes between pilot and full run] → The version is recorded per run; a campaign refuses to mix versions.
- [groot's cold start (tse up to about 8 s) costs groot arms wall time] → It is real for a first session; the report shows wall time apart from cost.
- [The checks are too strict or too loose] → Each check has a reference and a self-test; answer checks ignore case, order and `#`/`this.`; the pilot transcripts are read by hand once to see whether a fail was a real fail.
- [Subscription usage limits stop a long campaign] → The ledger survives a restart; the harness can resume where it stopped.
- [Hidden `rg` in plain arms is a stronger handicap than "no guidance"] → It matches "what most users have" (D1); the rich arms show the other end. The docs state it.
- [Raw transcripts hold local data (paths, the git user name)] → They stay in the ignored folder; the committed JSON is scanned before commit.

## Migration Plan

No migration. Rollback is a revert; nothing in `src/` changes.

## Open Questions

- **Full run spend (needs the user's OK; the one open question).** 8 tasks × 4 arms × 5 repeats = 160 runs: about $65 on `sonnet` (cap $100) or about $130 on `opus` (cap $200), about 6-12 hours. The product owner recommends `sonnet` first with a $100 cap, because the comparison is between arms, not models; `opus` can follow for the tasks where the result is close. Pilot result (2026-12-02): 8 runs, all pass, $0.49; the dry run projects the full run at $9.75 and about 0.5 h from the pilot medians ($0.05 per find run, $0.07 per refactor run, about 0.2 min each). That is a low bound, from the two hono tasks only; the monorepo and Python tasks are likely larger. With this data the product owner now recommends `sonnet` with a $30 cap (about 3x the projection; the per-run cap of $1.50 stays). Related: with a subscription login the runs use plan limits, not money; the user may prefer an API key for the full run.
