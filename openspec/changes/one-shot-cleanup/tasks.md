# Tasks

Each numbered group is one commit, and `bun run verify` is green after each. The commit message lists the removed tests and the behaviour that each one covered.

## 1. Status shows only what it prints

- [x] 1.1 A test helper that records the commands started by the runtime adapter, in place of the tool `running_servers` in the tsgo tests. Verify: the tests fail when the engine is set to the other one.
- [x] 1.2 Remove the list of running and stopped servers: `statusInfo`, `busySince`, `statusDetail`, `onEngine`, the registry snapshot, the pid, their formats and goldens. Verify: the goldens `fmt-status-found*` do not change; `groot status` prints the same bytes as before.

## 2. Servers live until the command ends

- [x] 2.1 A test first: `groot def A B` with an engine that cannot start gives the error for both names, starts each engine once and promises nothing. The same for a server that crashed twice.
- [x] 2.2 Remove idle stop, server cap, memory budget, the two env variables, `ps.ts` and total memory. Verify: no `ps` starts during `groot check` with two servers.
- [x] 2.3 Remove the 10 s wait, the replacement of a failed server, the crash count reset and the count of uses; `acquire` returns the handle. Verify: 2.1; the tests of one restart, engine fallback, engine switch and extra server deadlines pass unchanged in meaning.

## 3. One set of limits and texts

- [x] 3.1 Remove `oneShot`, `SERVER_LOAD`, the defaults 12, 16 and 50, and the text branches; the stop limits and the check wait become the defaults. Verify: the goldens of the shell do not change; the test that no note says `repeat` or `retry` stays, on the only form.
- [x] 3.2 The new second note of an extra server. Verify: its test with several names.

## 4. No look for late edits

- [x] 4.1 A test first, on the built command and on both engines: a dependency is edited, `groot check` runs at once and lists the error; it is undone, and the next `groot check` is clean.
- [x] 4.2 Remove `disk-changes.ts`, `diagnosticsMayLag`, `diagnosticsSettleMs` and the second pull. Verify: 4.1; one diagnostics request per file in a root over 5,000 files.
- [x] 4.3 `DocumentStore`: opening a file checks no other file. Verify: a test counts the `stat` calls; a file that another process changes while a rename is planned still stops the rename with nothing written.
- [x] 4.4 Found while testing 4.3, also in 0.14.0: `mv` put its edit at a wrong place when a file changed between the read of the server and the read of groot. Stop by the time of the file. Verify: `test/tools/write-race.test.ts` on both engines.

## 5. Nothing after the write

- [ ] 5.1 Remove the sync and the notices after the write of `rename` and `mv`. Verify: the tests of interrupts and rollback pass; tests that asked the same core after a write start a new one; `rename`, then `refs` and `check` of the new name, on the built command.

## 6. Texts and numbers

- [ ] 6.1 The Purpose of `server-status`, `document-sync` and `tool-core` by hand: an archive does not change it. Comments in `src/` that speak of a process that lives on. Verify: `rg -i "long-lived|idle|stays alive|server budget"` in `src/` and `openspec/specs/` finds only text about something else.
- [ ] 6.2 Lines in the CHANGELOG section `0.15.0`: faster `rename`, `mv` and `check`, the two env variables, the two texts.
- [ ] 6.3 Fix the lint warning `no-regex-spaces` in `test/shell/tests-in-files.test.ts`. Verify: `bun lint` prints no warning.
- [ ] 6.4 Measure the table of design.md again on the built command. Verify: numbers in the report; no language server is left running.
