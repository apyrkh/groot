## Context

`ctx.server(file)` syncs one file and waits for readiness. The handle already sees `publishDiagnostics` but only feeds readiness. The `DocumentStore` gives each document an LSP version that grows with every text change. See proposal.md for the why.

## Goals / Non-Goals

**Goals:** fresh diagnostics in the same call, also in a burst of edit-and-call; compact output; golden tests on both fixtures.
**Non-Goals:** workspace-wide diagnostics, code actions, a `didSave` flow, caching across calls beyond the freshness rules.

## Decisions

- **Push cache with versions.** `ServerHandle` keeps a `DiagnosticsCache`: per path, the last publish (`version`, items, receive time). `didClose` and a restart clear the entry, because versions restart at 1 on reopen and an old entry could look fresh.
- **Fresh means version >= the current document version.** The tool syncs all files first (one `ctx.server` per file, sequential), then reads each file's current version from the store, then waits in parallel. A later sync in the same call can bump an earlier file, so the wait uses the version at wait time, not the snapshot.
- **Quiet period.** After the first fresh publish, wait 300 ms with no further publish for that file (tsserver sends syntax, then semantic results). The quiet time counts from the publish time, so a repeat call on an unchanged file returns at once.
- **Cap and note.** Cap 5 s. On timeout the file section ends with `(no fresh diagnostics in 5.0s — may be stale)` and shows the cached items if any.
- **Server without versions.** A publish with no `version` counts as fresh when it arrived after the last open or change notification sent to the server.
- **Engine pull (added during build).** Measured on ts-ls 6.1: it advertises no pull diagnostics, publishes **no version**, and sends **nothing** when a file stays clean (empty to empty) or when a neighbour edit leaves a file's result unchanged. So a push can never say "done" for a clean file. Both TS engines accept `workspace/executeCommand` `typescript.tsserverRequest`; the provider's engine setup gets an optional `pullDiagnostics` that asks tsserver for `syntacticDiagnosticsSync`, `semanticDiagnosticsSync` and `suggestionDiagnosticsSync` and maps them to LSP shape (`source: "ts"`, category to severity, 1-based offsets to 0-based). This is synchronous, answers for the state after our `didChange`, and sees dependency edits. Push with version matching stays as the fallback for servers without either pull.
- **Settle re-pull, only when needed.** tsserver learns of an outside edit to a file groot does not have open from its watcher, about 50-100 ms late (measured: the dependency edit shows up 60 ms after the write). Open documents never lag: groot sends their text in the same call. So the engine has an optional `diagnosticsMayLag` check: the TS engines ask tsserver for `projectInfo` (file list) and stat every program file outside `node_modules` that groot has not open, plus the directory of every program file (a created or deleted file). If one changed in the last 2 s (the coarse-mtime window), or the check fails, the handle waits 120 ms and pulls again until two answers match (3 rounds max). Otherwise it returns the first pull. Warm cost went from ~130 ms to ~2 ms per call (see Measurements).
- **Pull (standard).** When caps show `diagnosticProvider`, send `textDocument/diagnostic` and use the `full` result; on an error answer fall back to push. A pull answer belongs to the state the server has after our notifications, so no version check is needed.
- **Format.** Code is shown as `<SOURCE><code>` (for example `TS2345`) when the server gives a source and a numeric code, otherwise the code as is. Newlines in a message become spaces; messages are cut at 300 characters with an ellipsis. Sort: severity, line, column.
- **Arg table.** `files` has its own spec; `file` moves to a shared neutral `fileArg` in `core/args.ts` used by `positionArgs`.
- **Layout.** `src/lsp/diagnostics.ts` (cache + wait, injected clock, unit tested with a fake clock), `src/tools/diagnostics.ts`, `src/tools/format/diagnostics.ts` (pure).

- **Fallback only when the server answered (review).** A crash, restart or shutdown during a pull is returned as the file's error ("crashed and was restarted — retry"), not hidden behind a 5 s push wait. If the settle re-pull never gives two equal answers, the last one is returned with the "may be stale" note.
- **Push cache guards (review).** A versioned publish newer than the document version groot sent is dropped (a late publish from before a close and reopen). For version-less publishes, "after the last change" is per file and uses an event counter, not a timestamp, so a change of another file does not make a result stale, and a publish handled in the same millisecond before the change does not count.

## Risks / Trade-offs

- [A dependency edited on disk changes the result of an unchanged open file; no version bump] → engine pull answers for the whole program state; open dependencies are synced by groot; for the rest the lag check turns on the settle re-pull. Tested on both fixtures (open dependency, never-opened dependency, cross-package edits). A watcher lag over about 360 ms would still be missed. Not seen by the lag check: an edit under `node_modules`, and a new file in a directory that holds no program file yet.
- [An engine without `typescript.tsserverRequest`] → falls back to push, which for a clean file never completes; the call ends at the cap with the "may be stale" note, never a silent answer. vtsls 0.3.0 supports the command (it forwards to tsserver), so it uses the same pull: the real-engine diagnostics tests give the same output on it, except the vtsls crash below (checked at review, not in CI: vtsls is not a dependency).
- [vtsls 0.3.0 crashes on a full-text `didChange` in some cases] → a vtsls bug, not a diagnostics one: for a change without a range it tells tsserver the range ends at `(lineCount, 0)` of the new text, one line past the end, and tsserver's `updateOpen` asserts "Bad line number". Seen when an open, not requested file (a dependency) is edited on disk. groot restarts the server and the call returns "crashed and was restarted — retry"; the retry is right. ts-ls (the default) is not affected. Known limit for the non-default engine; a possible later fix is a ranged `didChange` that covers the whole old text, for servers with incremental sync (a document-sync change, not done here).
- [300 ms quiet floor on every changed file] → accepted by A5; measured.

## Decisions without the user

- SCOPE/LOCKED CHANGE: A5 says "Diagnostics are push-based ... wait for the version, plus a 300 ms quiet period, cap 5 s; use pull if the server supports `textDocument/diagnostic`". The real default engine (ts-ls) does neither: no version in publishes and no publish for clean files. Push-only would hang 5 s on every clean file. Reason for the change: the engine-specific pull through tsserver (above) is used first; the A5 push flow stays as the generic fallback. `docs/project-context.md` A5 gets a short note.
- Source label: the code shows as `TS2345` because the engine sets `source: "ts"`; the formatter only upper-cases a short source (at most 4 characters) in front of a numeric code, so it has no language knowledge.
- Multi-line TypeScript messages are joined into one line (cut at 300 characters) to keep tokens low.
- `string[]` args now count items for `min`/`max` (schema `minItems`/`maxItems`), a gap in the arg table found by `files` (1..20).
- Settle only when the lag check says so (review): the re-pull exists for watcher lag of files groot does not have open; files groot has open and synced do not need it. The check is TS-engine code; the handle only knows "may lag: re-pull until stable".
- Sync is done file by file in the given order; a missing or unsupported file gives its own one-line section, and `isError` is true only when every file failed.

## Measurements

Apple M3 Pro, Bun 1.4.4, real ts-ls, median of 10 calls, one file:
- Cold (start, sync, readiness, first answer): single 886 ms, monorepo 908 ms.
- Before the lag check (settle on every call): warm unchanged file single 130 ms, monorepo 129 ms; edit on disk, then call: single 138 ms, monorepo 140 ms.
- With the lag check, nothing outside the open documents changed in the last 2 s: warm unchanged file 2 ms (both fixtures, ts-ls and vtsls); edit of the requested file, then call: 2-4 ms.
- A never-opened dependency edited just before the call: the settle still runs (+120-240 ms); with the settle off, that test fails.
