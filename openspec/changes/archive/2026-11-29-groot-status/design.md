## Context

See proposal.md for why. Current state:

- `ProviderRegistry` holds one entry per `(realpath root, provider id)`: the start promise, `inFlight`, and the idle timer. It has no public view of its entries and no last-use time.
- `ServerHandle` knows its state (`starting | running | restarting | failed | stopped`), its child `pid`, its open documents (`openPaths()`) and its `Readiness` (`isReady()`). It keeps the `EngineSetup` from `prepare()`.
- `pickTypeScript()` returns `{ version, source: "workspace" | "bundled" }`, but the engines only log it. ts-ls's `$/typescriptVersion` is also only logged.
- Tools reach servers only through `ctx.server(file)`, which starts and syncs a server. There is no read-only view.
- The runtime adapter has `name` and `pid`, but no version and no process info. The real-engine test already walks the process tree with `ps -axo pid=,ppid=`.
- `formatDiagnostics` prints a 50-cap line with the hint `use severity=error to narrow, or fix these first` unless `severity` is `error`.
- Tool schemas: 844 tokens for the five tools. A `groot_status` with no args costs about 45.

## Goals / Non-Goals

**Goals:**

- `groot_status` with the C5 shape, locked by goldens, checked on the real engine.
- Language bits (engine name, TS version and source) come from the engine.
- Process-tree RSS through the runtime adapter, simple and `ps`-based.
- `bench/procs.ts` for S5, documented.
- The diagnostics hint fix and the C7 sentence.

**Non-Goals:**

- No daemon, no registry or lock files, no state shared between sessions.
- No Windows support for RSS (it shows `RSS ?`).
- No status for other groot processes in the tool (that is the script's job).
- No change to readiness rules, idle shutdown or lifecycle behaviour.
- The S5 week of measurement itself is the user's step after this item.

## Decisions

### Data flow

```
groot_status tool ──► ctx.status() ──► registry.snapshot()  (no start, no timers)
                                   └─► handle.statusInfo()  (state, ready, busySince, open docs, pid, detail)
                                   └─► runtime.processTreeRss(pids)  (one ps call)
                  ──► formatStatus(snapshot)  (pure, goldens)
```

- `ToolContext.status(): Promise<StatusSnapshot>` is the one new context method. It is read-only.
- `StatusSnapshot` (neutral, in `src/core/tool-core.ts` or a small `src/core/status.ts`):
  - `version`, `pid`, `runtime`, `runtimeVersion`, `home?` (from `runtime.getEnv("HOME")`);
  - `servers: { language, root, engine, detail?, state, warmingMs?, rssBytes?, openDocs, idleMs? }[]`, where `state` is `ready | warming | starting | restarting | failed` and `idleMs` is missing while busy.
- `ProviderRegistry.snapshot()` returns each entry with its provider, key root, `inFlight`, `lastUsedAt` and the handle when the start promise has resolved (kept on the entry when it resolves). `lastUsedAt` is set on create and on every `release()`. It does not touch timers.
- `ServerHandle.statusInfo()` gives `state`, `ready` (`readiness.isReady()`), `busySince`, `openDocs`, `pid` (only while `running`: a dead process's pid may be reused) and `detail` (`setup.statusDetail`). A running server with no open documents shows `ready`: it has nothing to load.
- `Readiness.busySince()`: the clock time it last became busy. Set at creation and `reset()`, and on a progress `begin` or a `noteOpen()` when it was ready. Back-to-back loads (an `end`, then a `begin` within `quietMs`) stay one busy period. `warming <N>s` = `round((now − busySince) / 1000)`.
- The groot version is injected: `ToolCoreDeps.version?: string` (default `"?"`), passed by `src/cli.ts` from `package.json`. The core never reads files for it.

### Engine name and detail

- `Engine.name?: string`: display name (`typescript-language-server`, `vtsls`). Missing: the engine `id` is shown. Optional, so the fake provider and tests need no change.
- `EngineSetup.statusDetail?: string`: both TS engines set `TS ${ts.version} (${ts.source})` from `pickTypeScript()` in `prepare()`.

### Runtime adapter

- `Runtime.version: string`: `process.versions.node` on Node, `Bun.version` on Bun.
- `Runtime.processTreeRss(pids: readonly number[]): Promise<Map<number, number>>`: bytes per asked pid, for the pid and all its descendants. One `execFile("ps", ["-A", "-o", "pid=,ppid=,rss="])`, 2 s timeout. On `win32`, on error or for a pid not in the table, the pid is missing from the map (shown as `RSS ?`).
- The parsing is pure and lives in `src/runtime/ps.ts` (`parsePs(text)` → rows of `pid, ppid, rssKiB, command?`, and `treeRss(rows, pid)`), so it has a unit test and `bench/procs.ts` can reuse it. `ps` `rss` is in KiB on macOS and Linux.

### Formatter

- `formatStatus(snapshot): string` in `src/tools/format/status.ts`, pure.
- Line: `<language>  <root>  <engine>[ · <detail>] · <state>[ · <rss>] · <n> open · <idle>`. Two spaces after language and root, like the compact refs form.
- Root: absolute path; a `home` prefix becomes `~`.
- RSS: `round(MB)` + ` MB` below 1024 MB, else one decimal + ` GB` (1024 base). Unknown: `RSS ?`.
- Idle: `idle <N>s` below 60 s, else `idle <N>m` (floor). Busy: `busy`.
- Starting: `<language>  <root>  <engine> · starting`.
- No servers: `no language servers running (one starts on the first call for a file)`.
- Tool description (draft): "This groot process: its language servers, roots, readiness, memory and open files."

### S5 script (`bench/procs.ts`)

- One `ps -A -o pid=,ppid=,rss=,command=` read, parsed with `parsePs`.
- A groot process: the command matches `groot-mcp/(dist|src)/cli.(js|ts)` or a `groot-mcp` word at the end of a path or argument (`/.bin/groot-mcp`, `bunx groot-mcp`). A relative `src/cli.ts` or `dist/cli.js` also matches when the process cwd is the `groot-mcp` package (a dev run from a checkout). Of a chain of matches, only the deepest is kept, so `npm exec`, `sh -c` and `bunx` wrappers drop out.
- Its client: the nearest ancestor that is not a wrapper (`npm`, `npx`, `bunx`, `bun x`, `sh/bash/zsh -c`).
- Working directory: `/proc/<pid>/cwd` on Linux, else `lsof -a -d cwd -p <pid> -Fn` (its output is used even when it exits 1 because one pid is gone). An unknown root (`?`) is never marked `DUPLICATE`.
- Its servers: direct children. Each server's cwd is its root (groot spawns it with `cwd: root`).
- Output: one block per groot process (pid, client, cwd, tree RSS, its servers), then one line per root (servers, total RSS, `DUPLICATE` at 2 or more), then clients with 2 or more groot processes, then totals (groot processes, servers, roots with duplicates, tree RSS).
- `--json`: one JSON line with `at` (ISO time) and the same data. The script writes no file.
- `docs/BENCHMARKS.md`: a short "Duplicate servers (S5)" section: run `bun bench/procs.ts` when several sessions or subagents are busy; `bun bench/procs.ts --json >> ~/groot-procs.jsonl` to keep samples for a week.

### Small fixes

- Diagnostics: the 50-cap line has no hint. It is `+N more errors` (errors cut by the cap) and `+N more info and hints` (the rest), in the style of `+N more warnings`. The `severity`-based hint branch goes. Goldens `fmt-diag-truncated` and `diag-single-truncated` change in that line only.
- `docs/project-context.md` C7, after "Overall ratio at least 1.8x.": "It is re-checked at `release-v0-2`, once `outline` and `symbol_brief` are in, and measured like for like: reference tasks are also counted in the v0.1 form with snippets, so positions instead of lines do not inflate the ratio."

## Decisions without the user

- **Root shown as an absolute path, `~` for home.** Not relative: the workspace root relative to itself is just `.`, and roots outside it (git toplevel of an outside file) have no good relative form. This matches the C5 shape (`/repo`).
- **Runtime version in full** (`node 24.11.0`, `bun 1.4.4`), not the major only as in the C5 sample. It costs one token and helps bug reports.
- **TS source is groot's own choice** (`workspace` | `bundled`), not ts-ls's `$/typescriptVersion`. groot always passes `tsserver.path`, so ts-ls would report `user-setting` (as seen in S1), which hides the real origin. `GROOT_TS_SERVER_PATH` sets the engine binary, not TypeScript, so `user-setting` never applies. vtsls sends no notice at all, and this way both engines show the same detail.
- **RSS from one `ps` call** in the adapter, on every status call. No caching, no `/proc` reading. Windows gives `RSS ?`. The sum counts shared pages more than once (same method as S1); this is fine for comparing.
- **Server tree only per line.** groot's own RSS is not in the header: the C5 shape has none, and the S5 script reports the whole groot tree.
- **Warming time** counts from when the server last became busy (start, restart, or a new progress begin or open after it was ready), not from the first call.
- **`busy` instead of an idle time** while a call uses the server. `groot_status` itself is not a use.
- **Failed starts are not shown.** The registry already forgets them; the next call retries and shows the error. A server that failed after start (crashed twice) shows `failed`.
- **Optional `Engine.name` and `EngineSetup.statusDetail`.** A provider that gives neither still gets a valid line (engine id, no detail).
- **Version injected through `ToolCoreDeps.version`**, default `?`, so tests and other front-ends need no change.
- **S5 finds roots from the cwd of each language server child**, not from logs: groot spawns each server with `cwd: root`, so this needs no new log line and no product change. The groot process's own cwd is shown too (the client's start dir).
- **S5 groot match by command line**, keeping only the deepest match of a wrapper chain. A local dev run from source (`bun src/cli.ts` in this repo) matches through the `groot-mcp/src/cli.ts` path.
- **S5 samples via `--json` to stdout**, appended by the user. The script writes no file, so nothing in the repo or in groot holds state between sessions.
- **No hint on the diagnostics 50-cap lines** (user decision). They show only the count, named by kind: `+12 more errors`, `+3 more info and hints`. Like the warnings line, they are an exception to the A2 "how to get more" rule. Errors come first, so `severity` cannot narrow the list; an `offset` is in Part B (v0.3) if real use needs it.

## Risks / Trade-offs

- [`ps` output differs between systems] → only `pid`, `ppid`, `rss`, `command` with `=` headers, which both BSD and procps support; the parser skips bad lines.
- [`ps` takes 10–30 ms] → only on `groot_status`, which is rare. Other tools never call it.
- [The groot match in the script misses an unusual install path] → the match is one regex at the top of the script, easy to adjust; the user checks the first run against Activity Monitor or `ps`.
- [`lsof` is slow or missing] → used only on macOS for a few pids; a missing cwd prints `?` and the script goes on.
- [Status line is long] → it is a debug tool, called rarely; no extra tricks (§1 Target).

## Evidence

`bun bench/procs.ts` with three local groot processes (two on the same root, one on another). The totals line is shown in the final output order (moved to the end, with the duplicate-root count, after review):

```
groot pid 17879  client bun (pid 17877)  cwd /tmp/groot-bench-single-A/single  649 MB
  server pid 17912  typescript-language-server  root /tmp/groot-bench-single-A/single  574 MB

groot pid 17894  client bun (pid 17877)  cwd /tmp/groot-bench-single-A/single  646 MB
  server pid 17917  typescript-language-server  root /tmp/groot-bench-single-A/single  571 MB

groot pid 17895  client bun (pid 17877)  cwd /tmp/groot-bench-single-B/single  650 MB
  server pid 17922  typescript-language-server  root /tmp/groot-bench-single-B/single  575 MB

roots:
  /tmp/groot-bench-single-A/single  2 servers  1.1 GB  DUPLICATE
  /tmp/groot-bench-single-B/single  1 server  575 MB

clients with 2 or more groot processes:
  bun (pid 17877): 3

groot processes: 3, servers: 3, roots with duplicates: 1, tree RSS 1.9 GB
```

Schema: 888 tokens for six tools (budget 1800). Token tasks unchanged (groot 2170, baseline 5943).
