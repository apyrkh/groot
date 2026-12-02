**Approved** by the product owner (on the user's delegation) on 2026-12-02, with no changes.

## Context

See proposal.md (Why) for the measurements. Current state that shapes the approach:

- `ProviderRegistry` (`src/core/registry.ts`) owns all servers of one groot process: one entry per `(root, provider)`, with `inFlight`, `lastUsedAt` and a 10-minute idle timer. The idle stop deletes the entry and calls `handle.shutdown()`; the next call starts a new server. Eviction can reuse exactly this path (server-handle-split, Decision 4).
- `Runtime.processTreeRss(pids)` already exists (one `ps -A -o pid=,ppid=,rss=` call; empty map on Windows or on error) and feeds `groot_status`.
- `ServerHandle.importingMs()` is defined only while an engine with a ready signal has not sent it. It is language-neutral.
- `tool-core` `server(file)` always runs `sync`, then `waitReady`, then `settle` (warming note, importing answer, stuck note). Tools do not choose.
- The default readiness tracker makes every `didOpen` wait a 500 ms grace (`noteOpen`), so a late progress begin is not missed. This grace is what a first-touch call pays on ts-ls and basedpyright.

## Goals / Non-Goals

**Goals:**

- Bound the memory of one groot process without ever making an answer worse: a stopped server is started again by the next call, as after an idle stop.
- Never stop a server in active use or in the middle of an import.
- Let `outline` answer without the readiness wait where that is proven safe.

**Non-Goals:**

- A budget across groot processes (needs the shared daemon, Part B v0.6).
- Stopping or counting processes outside a server's process tree (the detached Gradle daemon).
- Cost-weighted eviction, a memory check on a timer, or eviction to make room before a call.
- File-level readiness for hover, definition or `symbol_brief`; a shorter open grace.
- A scan cache (cut, Decision 6).

## Decisions

### 1. Where: the registry, at the start of a new server

The registry checks the limits each time a new entry's start succeeds, and only then (review fix: a start that fails stops nothing, and a crashed server is not counted against the cap). The check runs in the background, chained so only one runs at a time; the new call does not wait for it. It never stops the new entry.

Why only at a start: in this registry a server count only grows at a start, and that is the worktree-flow trigger. A periodic check would spawn `ps` every interval on battery for little gain; the idle stop still covers servers that grow later.

Alternative: check after every call. Rejected: one `ps` per call (11-29 ms CPU) for growth that the next start or the idle stop handles.

### 2. What can be stopped, and in which order

A candidate is an entry other than the new one whose handle is `running`, with no call in flight, last used at least 2 minutes ago, and not importing (`importingMs()` undefined). Candidates are stopped oldest `lastUsedAt` first (plain LRU).

- **2-minute minimum idle:** parallel subagents in worktrees use their servers every few seconds, with no call in flight between calls. Without a minimum, LRU would stop a server an agent is using, and its next references call would pay a cold start (5.0 s instead of 0.15 s on typescript-eslint), again and again. 2 minutes is far above the gap between calls of an active agent and far below the 10-minute idle stop. A constant (a registry option for tests), not an env var.
- **Not importing:** stopping a server mid-import throws away 30-130 s of work. Starting servers are excluded too (no handle yet).
- **Plain LRU, no restart-cost weight:** with the kept `-data` folder, jdtls is ready 2.5 s after a restart; ts-ls takes 1.3 s, basedpyright 1.6 s. The costly Java case (a first import) is not caused by eviction, and importing servers are never stopped. A weight would add tuning for no measured gain.

Stopping a candidate = the idle stop: delete the entry, cancel its idle timer, record it in the stopped list (Decision 4), `handle.shutdown()`. After the `ps` await, each candidate is checked again (still the entry, no call in flight), because a call may have taken it meanwhile.

### 3. The two limits

- **Count cap** `GROOT_MAX_SERVERS`, default 8: while the registry holds more entries than the cap (the new one counted), stop the oldest candidate. Applies on every OS.
- **Memory budget** `GROOT_MEMORY_MB`, default a quarter of the machine's memory (4.5 GB on this 18 GB laptop): one `processTreeRss` call for the running entries other than the new one; while their sum is above the budget, stop the oldest candidate and subtract its RSS. The new server has no RSS yet; the check is about the servers already running.
- Both are soft. When no candidate is left, the new server still starts, and an info log says the limit is exceeded. A call is never refused or delayed.
- `0` turns a limit off. A value that is not a whole number ≥ 0 logs a warning and uses the default. Parsing is a pure function in `src/core/budget.ts`; `cli.ts` passes the env values and `runtime.totalMemoryBytes`.
- **RSS portability:** macOS and Linux (procps) through the existing `ps` call. On Windows, or when `ps` fails or lacks the columns (busybox), the map is empty: the memory part is skipped for that check (debug log), and the count cap still holds. No new process-reading code.
- **Why these defaults:** a quarter of memory keeps one repo with all three languages warm (ts-ls 1.26 + jdtls 1.09 + basedpyright 0.38 = 2.7 GB) plus a TS worktree on an 18 GB machine, and scales down on small machines. 8 servers is a backstop for Windows and many small servers (tsgo 0.1-0.2 GB); on macOS and Linux the budget usually acts first (4 ts-ls servers reach 4.5 GB).

Alternative: a count cap only (the fallback the product owner allowed if RSS is not robust). Rejected: RSS reading already works on both target systems, and the 30x range of server sizes (0.11 to 3.16 GB) makes a count a poor memory limit.

### 4. Stopped servers in `groot_status`

The registry keeps the 5 most recent stops (idle or evicted) with language, root, engine name, time and reason. A new start for the same key removes its record. Dispose and the replacement of a failed server are not recorded. `snapshot()` returns them; `status()` turns them into `stopped` entries of `StatusSnapshot`; the formatter prints one line each after the running servers, newest first. Exact text in the `server-status` spec. The budget line names its env var, so an agent can tell the user what to raise.

Alternative: a separate summary line with totals. Rejected: the running lines already show each RSS; one line per stop is enough and stays short.

### 5. Readiness level per tool

`ToolSpec` gets `readiness?: "file" | "project"` (default `project`). In `server(file)`, a `file` tool skips `waitReady` and `settle` after the sync, unless `handle.importingMs()` is defined; then it takes today's path (wait, importing answer or stuck note). `workspaces()` and `openDependents` always use project readiness. "None" needs no field: a tool that never calls `server()` (`groot_status`) starts nothing.

Only `outline` becomes `file`. Evidence: `documentSymbol` without the wait was identical in 23/23 files on ts-ls and basedpyright, also on a cold server's start file (answered at 226-328 ms instead of about 1270 ms). It saves 475-800 ms per new file on ts-ls and about 500 ms on basedpyright; tsgo gains nothing and loses nothing. jdtls gave no `documentSymbol` answer during an import within 25 s, so an importing server keeps the importing answer.

Alternatives:
- Hover and definition at file level. Rejected: 3 of 11 newly loaded files on typescript-eslint gave `any` or a wrong target without the wait.
- File level only when the file's project is already loaded (provider project keys). Rejected for now: it needs a per-engine notion of "loaded", and a wrong guess gives a silently worse answer.
- Per-engine levels. Rejected: the outline result was the same on every engine measured; one tool-level rule is enough.

### 6. Scan cache: cut

What is scanned per call today:
- `scanTree` (directory walk, no stat) in `openDependents` (references, `symbol_brief`, rename, `lsp_definition` with `kind: implementation`) and once per provider in `workspaces()`: 1.4 ms on hono, 6 ms on mockito, 23-40 ms on log4j and typescript-eslint.
- The Java disk scan (walk + stat) before each call, skipped within 2 s of the last (about 100 ms on 48 000 files, measured in java-provider).
- The tsgo disk scan before a diagnostics pull, capped at 5 000 files.

A warm `lsp_references` on typescript-eslint takes 150 ms, of which the walk is about 40 ms; agent turns are seconds apart. A cache that lives across calls would need invalidation, or it could miss a file the agent just created, which breaks the "complete answers" priority. Sharing one walk between the providers in `workspaces()` would save about 80 ms per `lsp_workspace_symbol` call on typescript-eslint. Neither is worth new code now. Revisit with a repo where one walk costs over about 200 ms.

Proposed new text for D3 item 5 in `docs/project-context.md` (applied in the build, task 6.2):

> 5. `server-budget` (needs: server-handle-split) — a server cap with LRU eviction and an RSS budget (moved earlier from the v0.6 idea, because worktree flows start many servers), and readiness levels per tool (none / file / project). The scan cache per server was cut on data: one walk costs at most 40 ms on the largest repo measured (typescript-eslint), and a cache across calls could miss new files.

### 7. Runtime adapter

`Runtime.totalMemoryBytes: number` (`node:os` `totalmem()`, read once). Bun inherits it from the Node runtime. Only the default budget uses it.

### Decided by the product owner on 2026-12-02

On the user's delegation:

1. Target: an LLM agent in a medium or large repo, often with several worktrees. Priorities: complete, trustworthy answers in few calls; then memory and battery; tokens third.
2. Eviction never makes an answer silently worse. A call to a stopped root restarts the server and answers as a normal cold start, including Java's importing answer.
3. `groot_status` shows stopped roots briefly.
4. Weigh restart cost in the eviction order only if simple; plain LRU is fine if justified (it is: Decision 2).
5. RSS budget only if RSS can be read robustly through the runtime adapter (macOS and Linux; Windows best-effort or skipped); else a count cap with an env var.
6. Readiness levels only where they cut waits and stay trustworthy; for Java during the import, keep the importing answer if jdtls cannot answer reliably.
7. The scan cache only if measured cost justifies it; else cut it with data and propose the D3 text update.

### Decisions without the user

Made while proposing, inside the locked decisions and the guidance above:

1. Both limits: count cap (default 8, `GROOT_MAX_SERVERS`) and memory budget (default a quarter of the machine's memory, `GROOT_MEMORY_MB`); `0` turns either off.
2. Windows: count cap only (no `ps`); no Windows process API.
3. The check runs only at a new server start, in the background; limits are soft.
4. Never stop: the new server, a server with a call in flight, one used in the last 2 minutes, one importing, one starting.
5. Plain LRU by last use.
6. Stopped list: the last 5 stops, idle stops included; the line names the env var of the limit.
7. Only `outline` is file level; hover, definition and the rest stay project level.
8. Scan cache cut (Decision 6); D3 item 5 text updated in the build.
9. The idle timeout (10 min) does not change.

## Risks / Trade-offs

- [Many roots in active use at once: nothing is old enough to stop] → The process goes over the budget until servers age past 2 minutes and the next start checks again. Memory comes second to answer speed and trust.
- [Servers grow after the check: ts-ls 0.80 → 1.26 GB, jdtls up to 3.16 GB during an import] → The budget is a soft limit checked at starts; the 10-minute idle stop is unchanged.
- [RSS counts shared pages, so the sum is a little high] → It can stop a server a little early; such a server is idle for 2+ minutes and restarts in 0.1-2.5 s.
- [The detached Gradle daemon (about 250 MB) is outside the process tree] → Not counted, not stopped; already documented in `docs/BENCHMARKS.md`.
- [A stopped jdtls is still shutting down (up to 5 s) when a call starts a new one on the same `-data`] → The same as an idle stop today; two jdtls on one `-data` were checked to work (java-provider).
- [Separate agent sessions each run their own groot, so the budget is per process] → Out of scope; the shared daemon (Part B) is the fix.
- [A future engine whose `documentSymbol` needs the project] → The level is per tool; such an engine would need the level to become per engine. Not the case for the three engines measured.

## Migration Plan

Additive. `GROOT_MAX_SERVERS=0 GROOT_MEMORY_MB=0` gives today's behavior. `groot_status` keeps its current lines and adds stopped lines. Rollback = revert the PR.
