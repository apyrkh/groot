## Context

`lsp-core` has `ServerHandle.open(path)`: a map of open docs, `didOpen` once. There is no stat check and no `didChange`. `ToolContext.server(file)` calls it and returns the handle. No tool exists yet. Resolution and sync become core services that tools use later (A3: resolve → sync → request → format).

## Goals / Non-Goals

**Goals:** A2 resolution rules, A5 sync (stat checks, versions, LRU, mutex), tests for outside edits, drifted lines, several matches, non-ASCII lines.
**Non-Goals:** tools and formatters; diagnostics wait and pull diagnostics; rename pre-write guard and `didChange` after a rename (item 7 reuses the store); file watcher.

## Decisions

- **Resolver is pure.** `resolvePosition(text, input)` in `src/core/position.ts`; no I/O, no language names. Golden-style unit tests.
- **Identifier rule lives in the core as a Unicode default** (letters, marks, digits, connector punctuation, `$`, ZWNJ, ZWJ: ID_Continue as in the engine). It is the same for every language v0.1 supports. A provider hook can come with a second language (A3 says do not build out extension points yet).
- **Position units.** `column` and the columns in notes are 1-based UTF-16 code units, the same unit as the LSP offset. This is the "1-based `line:col`" of §1: `tsc` and ts-ls print the same numbers, and a column that came from groot output can be fed back without conversion. It differs from a code-point count only after an astral character (emoji) on the same line; agents almost always pass `symbol`, not `column`.
- **Order of the ±3 search.** Distance 0, then +1, -1, +2, -2, +3, -3. Insertions above are the common drift, so the later line wins a tie.
- **`DocumentStore`** in `src/lsp/document-store.ts`, owned by `ServerHandle`. It takes the runtime and three callbacks (`open`, `change`, `close`) that send the notifications. This keeps it testable without a process.
- **Stat before read.** The stat taken before a read is the one stored, so an edit during the read is seen on the next call.
- **Coarse mtime.** A stored doc whose `mtimeMs` is within 2 s of the wall-clock time of its last read is re-read even if `mtimeMs` and `size` match. `didChange` is sent only if the text differs.
- **The target is always re-read.** One read per call ("when in doubt, re-read"). It catches a same-size edit that kept an old mtime (`cp -p`, `rsync -t`, `touch -r`), so the text used for resolution always matches the disk. Other open docs stay stat-only.
- **Snapshots.** `sync` returns a copy of the doc, so a later sync from a parallel call never changes the text a tool resolves on.
- **Missing target** errors name the file as the agent gave it (`file not found: src/a.ts`), not the realpath.
- **BOM** is removed from the text kept and sent; the store remembers `bom`. Disk writers (`lsp-rename`) must write it back, and LSP offsets from the server are relative to the text without the BOM.
- **LRU** is a `Map` in touch order. The target is touched first, so it is never evicted. Eviction sends `didClose`.
- **Mutex** is a promise chain per store. The sync step covers target and all open docs.
- **`ServerHandle.open`** stays as a thin call to `sync` (the dependents code and tests use it). `sync(path)` returns `{ text, version }`.
- **`ctx.server(file)`** returns `text`, `version` and `locate(input)`, which resolves on that exact snapshot. Nothing reads the disk twice.
- **Errors** for a missing file: `file not found: <path>`.

## Risks / Trade-offs

- Stat of up to 50 open files per call: cheap compared to a language server round trip.
- A same-size edit that keeps an mtime older than 2 s is not seen for a non-target open doc until it becomes a target or changes again. Only mtime-preserving writers do this; accepted.
- The 2 s window compares the file's mtime with the local wall clock; a network file system with clock skew may re-read more often (harmless) or, in rare cases, miss an edit of a non-target doc.
- Full-text `didChange` of large files on every edit: accepted (S3 showed 10 MB is fine).

## Decisions without the user

- Unicode identifier rule in the core (ID_Continue incl. combining marks); UTF-16 columns as the §1 "1-based `line:col`"; tie order (+ before -) for drifted lines.
- Review: the target file is re-read on every call, so a same-size edit with a preserved old mtime is still seen.
- Review: missing-file errors use the path as given; `sync` returns a snapshot.
- Review: kept the identifier rule in the core (not a provider hook). It is the Unicode ID_Continue default shared by the v0.1 languages; per A3, a provider override comes with a second language.
- Review: `didChange` does not open a readiness grace window (no extra 500 ms per edited call). `lsp-diagnostics` waits on the diagnostics version instead.
- 2 s coarse-mtime window and "skip `didChange` when text is identical".
- BOM stripped from sent text.
- `ServerHandle.open` kept as an alias of sync.
- No SCOPE/LOCKED CHANGE needed.
