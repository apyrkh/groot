# Design

## Context

See proposal.md for the why. Facts that shape the approach:

- groot is one process per command. The language server starts with the name lookup, so it reads the files before `rename` itself begins.
- `writeAll` checks every file against its snapshot, writes temp files next to the targets, then renames them one by one. It rolls back on an error, but a signal just kills the process.
- The core already has a cancel path: an `AbortSignal`, and a write phase that a cancel cannot cut. Nobody fires that signal today.

## Goals / Non-Goals

**Goals:** each case a-g of D12 item 2 is refused, finished or named in the answer.

**Non-Goals:** repair of a tree after SIGKILL (a journal); locking against editors (the snapshot check covers them); editing mock paths; gaps of the reading commands (D12 item 3).

## Probes

macOS, Node 24.18 and Bun 1.5, both engines: `tsgo` and `typescript-language-server` ("ts-ls"). The code was scratch code, not kept.

- **Name in use, by references.** Give the server the edited texts without writing them, then ask `references` at the renamed declaration again. Compare with the answer before, moved by the edit. 16 cases with a known result, among them parameter, callback parameter, outer use, global, `const`, function, import, property, destructuring, base class method, shorthand, re-export, overloads. Both engines gave the same result: 15 right, 1 false alarm, on the old name that groot itself keeps in `export { b as a }`. When places inside the edit's own new text do not count, all 16 are right on both engines. A type renamed to the name of a constant gives no alarm, which is right: they do not share uses.
- **The same with 10 packages**, each with its own tsconfig, clash in the last one: right in 3 of 3 runs on both engines.
- **Cost:** about 1 ms (tsgo) and 3-6 ms (ts-ls) for a few files; 4.2 s and 8.1 s for 2,001 edited files.
- **Name in use, by definition** at each edited place: finds only half of the cases (not the places that the new name takes over), and needs one request per use.
- **Same name twice in one file.** `documentHighlight` at one declaration covers the other one exactly when they share their uses: overloads, merged interfaces, function + namespace, getter + setter yes; two locals, static + instance no; same on both engines, 0.1-1.3 ms. `definition` differs between the engines for overloads (tsgo gives all, ts-ls one).
- **`interface Dual` + `const Dual`:** `definition` gives both, `rename` renames both, but `references` and the highlight give only one of them. Today `refs Dual` prints the type uses only, with no note.
- **Lock.** A prototype with a lock around the whole command, two renames of one symbol at once: 20 of 20 runs consistent (0.14.0: 4 of 20 mixed).
- **Signals.** The prototype fires the core's cancel on a signal, 2,001 files, on Node (on Bun only a small script that catches the three signals and finishes its writes: right). During the planning: exit 130 in about 40 ms, nothing written (4 of 4). During the write: all 2,001 files new, no temp file, exit 130, 143, 129 (6 of 6). 0.14.0: 4 files new, 1,997 old, 1,997 temp files. The write of 2,000 files takes 0.6 s; the exit came 3-5 s after the signal. The rest is most likely the server sync after the write (not measured apart).
- **SIGKILL during the write**, then `rename widget gizmo`: the dead lock was taken over, but the answer was only `no symbol named "widget"`, and 1,997 temp files stayed. So the next run needs the note and the cleanup.
- **Closed terminal:** Node and Bun get SIGHUP and go on; the write to stdout then fails with `EIO`. Found while building: Node opens the terminal again at the first use of stdout, and on macOS that open never returns once the terminal is closed (groot hung with all files written). So stdout is opened when the signal handlers are set.
- **Large files:** reading and searching 8 MB takes about 4 ms.
- **`mv`, both engines:** `import`, `import()` and `import("…")` types are updated; `vi.mock("…")`, `jest.mock`, `requireActual`, `require.resolve` and `new URL` are not. A moved test file keeps its own `vi.mock("./dep")`, which then points nowhere: the same fault, so it is in scope.
- **Many uses:** at 16,000 uses, `splitWideEdits` takes 25 s, the apply step 0.4 s, locating all edits in one call 1 ms.

## Decisions

1. **The lock covers the whole command, not only the write.** The shell takes it before the name lookup, for `rename` and `mv` without `--dry-run`. A lock around the write alone leaves a hole: the second command can read the tree while the first one writes, miss a use, and pass the snapshot check. The price: parallel renames run one after the other, 0.5-3 s each.
2. **Place of the lock: `groot.lock` in the git folder of the root** (for a linked worktree or submodule, the folder that its `.git` file names). git never shows it, and each worktree has its own. Without git there is no git status, so it is `.groot.lock` in the root. Not the system temp folder: sandboxed agents can have different ones, and then the lock locks nothing.
3. **Lock file:** created with "fail if it exists". It holds the process id; just before the write, also the command and the paths of the temp files. It is stale when the process is gone or the file is older than 10 minutes (a process id can be used again). A stale file is removed by one waiter at a time, under a second short-lived file and after a second look, so that nobody removes the new lock of a faster waiter (moving it aside and comparing, the first plan, took a live lock away for a moment). The owner looks at its lock again just before the write and refuses when it is not its own any more (a machine that slept). Poll every 50 ms, up to 30 s.
4. **A lock that cannot be created is a note, not a refusal.** The snapshot check still works, and a read-only git folder must not turn `rename` off.
5. **A signal fires the core's cancel.** This adds no second mechanism: before the write the cancel gives "nothing written", during the write the phase ends first. After a signal, groot skips the server sync that follows the write, so it ends soon after the write itself: a harness may send SIGKILL a few seconds later. The core waits for the cleanup of a cancelled `mv`, so its new folders go away. An answer that cannot be printed (`EIO`) is not a crash.
6. **No journal for SIGKILL.** The next `rename` or `mv` removes the temp files named in the lock and says that the tree may be mixed; git has the old content. It does not refuse: the user may have fixed the tree already.
7. **Name in use: refuse, not warn.** The server proves the change of meaning and gave no false alarm in the probe, so a refusal costs nothing in good cases. Two declarations that clash but share no use have separate references, so the check also asks for errors at the new name, before and after, in the edited files that had it. A warning after the write is too late: the code compiles and does something else. `--dry-run` shows the edits, so the way on by hand stays open. No `--force`: another name is the answer.
8. **The check runs only when the new name is a word in some source file**, found in the scan that `rename` does anyway. A place can change its meaning only if the name stands there. So a fresh name costs nothing, and the 4-8 s are paid only for a very large rename to a used name. All edited files must be open with their new texts for the check, also past the open-file limit.
9. **Unread files.** Limit 8 MB, the one of `groot grep`. Over it, a file counts as a use for loading its project, because the server reads files itself. A file or folder that exists but fails to read refuses a real write: the server cannot read it either. The check uses the scan of all source files before the write, so it also sees files of projects that are loaded.
10. **Same name twice: ask the server only when a file has two declarations of the name.** Two that share their uses (highlight) are one symbol. Two that do not, but where `definition` at one gives the other one too, are a type and a value with one name (`const User` + `type User`, very common with schema libraries): one match for every command, never a list. `def` and `rename` cover both from one place. `refs`, `brief`, `hover` and `impl` cover one half per place, so the shell asks at both (a CommonJS `exports.save = save` and its function are such halves too: only the export leads to the function), as for two names in one call, and prints the place before each answer. An answer that is the same for both is printed once. Everything else (two locals, static + instance) is a list.
11. **`mv` resolves the string, it does not match text.** `"./math"` counts only when it leads to the moved file from the file it is in, so a neighbour with the same name gives no false line. The path rules of TS are a provider hook. groot lists and does not edit: it cannot know what a string is for.
12. **Many uses:** compute the line starts once per file, find a line by binary search, and join the new text from parts.

## Decisions without the user

- Refuse on a name in use (7), with no force flag.
- Wait 30 s for another write; a lock older than 10 minutes is stale.
- A type and a value of one name in one file: one match for every command, two answers where the server answers for one half (decided by the product owner; the first plan had a list for `refs`, `brief`, `hover` and `impl`).
- The moved file's own mock paths are in scope.
- One version, 0.15.0, for all of D12, as told by the coordinator. The D12 rule in `docs/project-context.md` says "One version per item"; task 7.2 changes that line.

## Risks / Trade-offs

- [A rename adds a method that overrides one of a library's base class, and no workspace file has that name] → not found, since the check does not run. Accepted: rare.
- [A name in use only in `.vue`, `.astro` or other files no server reads] → not checked. The existing note counts only mentions of the old name.
- [`refs Dual` for a type + value pair is longer, and an import line stands in both answers] → the answer before covered one half, with no note.
- [Two containers on one folder do not see each other's process ids] → the lock looks stale there and does not protect; the snapshot check stays.
- [An unreadable source file blocks every real rename in the repo] → the refusal names the file; `--dry-run` works.
- [More projects load because of files over 8 MB, or uses in files of 1-8 MB] → a slower call, not a wrong one.
- [D12 item 5 plans to remove cancellation as dead code] → it is in use now for `rename` and `mv`; item 5 must keep it there.
- [Two declarations of one name on one line count as one match, as before] → a ready command names a line, not a column, so a list could not tell them apart.
- [A process id used again within 10 minutes after a SIGKILL] → `rename` and `mv` wait 30 s and refuse until the lock is 10 minutes old. Accepted: rare, and the answer names the process.
- [Windows is not probed] → signals there differ; the lock works the same way.
