# Design

## Context

`groot.ts` always runs the core in one-shot mode: one command, then the process ends. Inside one command the core can still get several calls: several names, the name lookup before the answer, the outlines of `grep`, a second server for diagnostics, extra servers. What these need stays.

`rename` and `mv` hold a lock on the root from before the first server starts until the end. So a server never lives through a write of another groot command.

## Pieces

"Reachable" means: can it change what a command does today?

| Piece | Reachable today? | Who uses it | Decision | Why |
|---|---|---|---|---|
| Idle stop | no, 10 minutes | nobody | remove | the process ends first |
| Server cap, memory budget, their env variables | the check runs, but stops nothing before 2 idle minutes; with a second server it runs `ps -A` | nobody | remove | no effect, a process start for nothing |
| RSS, `ps.ts`, total memory | only by the budget and the list of servers | nobody | remove | no reader left |
| List of running and stopped servers, `statusInfo`, `busySince`, `statusDetail`, `onEngine` | no, `groot status` hides the list | tests that ask which engine answered | remove | the tests look at the started processes instead |
| `SERVER_LOAD`, `oneShot` and its texts | no | tests | remove | one set of limits: 200 files, 100 projects, 100 dependents |
| Default limits 12, 16 and 50 | only when a caller gives no value; the shell always gives one | tests | remove | two values for one limit |
| Wait of 10 s after a failed start | yes: `def A B` with a broken engine | later names | replace | keep "do not start it again", drop the clock and the promise |
| Replace a server that crashed twice | only when a command runs on for 10 s after the crash | nobody | remove | a failed server stays failed |
| Crash count reset after 5 minutes | no | nobody | remove | no command lives so long |
| Count of uses (`Lease.release`) | it feeds only the idle stop, the budget and the replacement | nobody after this change | remove | nothing would read it |
| Scan of the root before a check, second check | yes, costs time | only edits made during the check | remove | the server starts after the edits |
| Check of all open files at each open | yes, costs time | only edits made during the command | remove | see "Edits during a command" |
| Sync and notices after a write | yes, costs time | nobody: the server is stopped next | remove | no question follows a write |
| Notice of folders that `mv` made | yes | the edit request of `mv` | keep | the server needs it before it answers |
| Registry map, one start per root | yes | several names, diagnostics server, extra servers | keep | |
| One restart after a crash | yes | later names, later outlines of `grep` | keep | |
| Engine fallback, switch and repeat | yes | mixed TypeScript configs | keep | |
| Request timeout, readiness cap, kill at a deadline | yes | every command | keep | |
| Stop limits 250 and 350 ms, check wait 30 s | yes | every command | keep | they become the only values |
| Cancel path of `rename` and `mv` | yes, by a signal | interrupts | keep | file-writes |
| Read the asked file again at each use | yes | the guard before a write, a changed range in `refs` and `def` | keep | one read, and it is the safe side |
| Two misses, then an extra server is not asked | yes: many names with places | later names | keep | else each name waits one more second |

## Measured

macOS, Node, medians of 5 runs, prototype with only these parts cut, made before the last fixes of `honest-answers-2`. Files with old times, generated projects, TypeScript 7 unless said.

| Command | Before | After |
|---|---|---|
| `check`, 4,900 files | 0.18 s | 0.14 s |
| `check`, 5,200 files | 0.41 s | 0.15 s |
| `check`, 300 files, TypeScript 6 server, file edited just now | 1.12 s | 0.98 s |
| `rename` in 300 files | 2.48 s | 0.35 s |
| `rename` in 1,500 files | 4.11 s | 1.03 s |
| `mv` with 300 importers | 2.48 s | 0.35 s |
| `rename` in 90 packages | 0.98 s | 0.52 s |
| `refs` in 90 packages | 0.51 s | 0.48 s |
| `rename` in 3 packages | 0.10 s | 0.10 s |

The built change, old and new build in turns, in the same order: 0.20 → 0.17, 0.43 → 0.17, 1.10 → 0.96, 2.52 → 0.37, 4.21 → 1.11, 2.51 → 0.36, 0.91 → 0.46, 0.46 → 0.44, 0.10 → 0.10 s.

For the 300 files, without the sync after the write alone: 0.44 s. Without the check of open files alone: 0.74 s.

The whole test suite ran on the prototype, made from the code with `honest-answers-2`: 1,572 tests pass, 14 fail. All 14 send a second call to the same core after an edit or a write, or test the removed step itself.

## Decisions

1. **A failed start stays in the registry map** as its rejected promise. Each later use gets the same error, with no second map, clock or flag. A server that crashed twice needs no code there at all: each request on it fails with its error text.
2. **`acquire` returns the server handle.** The count of uses goes with its readers.
3. **Edits during a command.** Before, an edit of another process in the 0.1 to 1 s of a command was seen when a later file was opened. Now a reading command may answer for the state at its start. It never mixes the two: a place in an open file whose text on disk is another one is asked for again, as it was before for files that groot had not opened. When the asked place itself moved, the command stops and says so: the old place may hold another symbol. A write is as safe as before: just before it, each file is compared with the text that the edit was made for (time, size and content).
   That comparison does not see an edit made between the read of the server and the first read of groot. `rename` mostly noticed it, as each place must hold the old name; `mv` wrote its new path over other text (a hole of 0.14.0, found by the tests of this change). Both now stop when the file was written after the server started, by its change time (`ctime`), which `cp -p` or `rsync -t` cannot set back. It takes the place of the comparison of document versions, which only a second call at the same time could change.
4. **One value per limit**, in `budget.ts`, given to each step. The steps have no defaults of their own.
5. **Which engine answered** is read in tests from the commands that the runtime adapter started. No code in `src/` for it.
6. **Requirement names.** OpenSpec does not let a changed requirement lose a scenario. Where one goes, the old requirement is removed and a new one with a new name keeps the rest.

## Decisions without the user

- The count of uses goes too, though the first list of this item kept "leases". What the list wanted to keep, one shared server per root, is the map.
- The two env variables go with no warning. The README named them until 0.8.1 (`groot-mcp`); since the MCP server was removed they have had no effect.
- The sync after a write goes, and with it the note `(the server was not told of every change; ...)`.
- `pid`, `status`, `readiness` and `lastStderr` of a server handle stay: tests of crash, restart and readiness read them, and a comment says so.
- groot no longer declares `didRename` to a server, as it never sends that notice.
- The note of an extra server that hangs twice says "this command does not ask it again".
- Two changes for item 5. The seam: this one changes what runs, `repo-tidy` changes names, places and texts of the repo.

- Found in review: the request timeout said "Retry", and `mv` with no edits said "run the command again in a moment". A new server starts from nothing, so both texts name another way on.

## Risks / Trade-offs

- [An edit in the middle of a command] → decision 3. It may be missing in a reading answer; the next command has it.
- [A server that answers a first check too early] → not seen on either engine in the suite. The version check of pushed diagnostics stays.
- [A daemon later] → it must bring its own management. Nothing is planned; the code is in git.
- [A disk with its own clock, up to about a second ahead of the machine (some network or VM mounts)] → a write just before the command can look newer than the server, and the write is refused. Running it again works, as the error says. A file that carries a time further ahead does not count.
- [A new file with a use, created while the command runs] → it is not in the edit, as if it were created right after the command. 0.14.0 is the same.
- [Many tests change] → a test that only made a second call for convenience starts a new core. A test goes only when its behaviour goes; the commit message lists each removed test with the removed behaviour.
