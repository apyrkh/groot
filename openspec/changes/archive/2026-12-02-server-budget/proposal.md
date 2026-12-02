## Why

One groot process can serve many roots: subagents share the parent's groot (S5), and in worktree flows each worktree is its own root with its own servers. Each server costs 0.1-3.2 GB (measured below), and today only the 10-minute idle timer stops them. Also, every first call on a new file waits about 500 ms for readiness, even for `outline`, whose answer does not depend on project loading.

D3 item 5 asks for four parts. Measured on this machine on 2026-12-02 (spikes/.cache clones, process-tree RSS through the runtime adapter):

- **RSS per server:** ts-ls 0.80-0.87 GB after the first answer, 1.1-1.26 GB after more files (hono, typescript-eslint); tsgo 0.11-0.23 GB (typescript-eslint, a few files; 0.85 GB in S4 after all queries); basedpyright 0.36-0.38 GB (click); jdtls 0.68 GB warm, 1.09 GB after references, 3.16 GB during a cold import (mockito). A 30x range, so a count cap alone is a poor memory limit.
- **Reading RSS:** `ps -A -o pid=,ppid=,rss=` (already used by `groot_status`) takes 11-29 ms per call on macOS and runs in Linux CI. No `ps` on Windows.
- **Restart cost after a stop:** ts-ls 1.3 s to ready, then 5.0 s for the first references on typescript-eslint (0.15 s warm); tsgo 0.1 s; basedpyright 1.6 s; jdtls 2.5 s with its kept `-data` folder (a first import is 32 s with a warm Gradle cache, 130 s with an empty one). Eviction keeps `-data`, so a JVM restart is in the same range as the others.
- **First-touch wait:** ts-ls waits 475-800 ms per newly opened file, basedpyright about 500 ms (both the 500 ms open grace); the requests themselves take 1-55 ms. `documentSymbol` sent without the wait was identical in 23/23 files (17 ts-ls, 6 basedpyright), and on the start file of a cold server too. Hover and definition were not: on typescript-eslint, 3 of 11 files gave a hover of `any` or a wrong definition target without the wait (each was the first file of a package not loaded yet). tsgo waits only 1-24 ms. jdtls does not answer `documentSymbol` during an import at all (no answer in 25 s).
- **Scans per call:** one `scanTree` walk costs 1.4 ms (hono), 6 ms (mockito), 23-40 ms (log4j, typescript-eslint, about 70 000 entries); a warm `lsp_references` on typescript-eslint takes 150 ms in total. The Java disk scan already skips a rescan within 2 s.

## What Changes

- **Server budget.** When a new server starts, the registry stops least-recently-used servers until there are at most `GROOT_MAX_SERVERS` (default 8, the new one counted) and the process-tree RSS of the running servers is within `GROOT_MEMORY_MB` (default: a quarter of the machine's memory). Only servers with no call in flight, idle for at least 2 minutes, and not importing are stopped. The limits are soft: a call is never refused or delayed. On Windows (no RSS) only the count cap applies.
- **A call to a stopped root** starts the server again, as after an idle stop today: a normal cold start, including Java's importing answer when the import is not done.
- **`groot_status`** also lists the last 5 stopped servers, with why and when: `stopped 3m ago (idle)` or `stopped 3m ago (memory budget 4.5 GB, GROOT_MEMORY_MB)`.
- **Readiness level per tool.** A tool declares `file` or `project` readiness (default `project`). `outline` becomes `file`: it does not wait for readiness, except on a server that is importing, which keeps the importing answer. All other tools stay `project`. Tools with no server (`groot_status`) are already "none".
- **Cut: the scan cache per server.** A walk costs at most 40 ms on the largest repo at hand, and a cache across calls could miss files the agent just created (a silently incomplete answer). Not built. The D3 item 5 text is updated to say so.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `lsp-lifecycle`: new requirement for the server budget (count cap, RSS budget, LRU eviction, what is never evicted); the idle shutdown records the stop.
- `server-status`: stopped-server lines and their golden shapes.
- `tool-core`: readiness level per tool; `outline` is file level.

## Impact

- Code: `src/core/registry.ts` (budget, eviction, stopped list), a small pure `src/core/budget.ts` (env parsing, defaults), `src/core/tool-core.ts` (readiness level, status), `src/core/status.ts`, `src/tools/format/status.ts`, `src/tools/outline.ts`, `src/cli.ts` (env vars), runtime adapter (`totalMemoryBytes`).
- New env vars: `GROOT_MAX_SERVERS`, `GROOT_MEMORY_MB`. README and `docs/project-context.md` (D3 item 5) updated.
- No change to TS, Python or Java providers, to tool output other than `groot_status`, or to the locked decisions.
