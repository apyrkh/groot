# Tasks

Every test runs the one-shot core or the built command. Tests of the server's behaviour run on both engines.

## 1. Failing tests first

- [x] 1.1 Tests for names: a name in use (each scenario of "New name already in use"), two `setup` in one file, type + value for every command (both halves used, one half without uses). Verify: they fail on the current code for the reason in the spec.
- [x] 1.2 Tests for unread files: a use in a 1.1 MB file of another package, a file and a folder without read permission (skipped for root). Verify: they fail.
- [x] 1.3 Tests for `mv`: mock of the moved file, mock in the moved file, index file, same string for a neighbour. Verify: the first three fail.
- [x] 1.4 Process tests with the built command: two renames at once, a signal before and during the write (wait for the first changed file, no fixed sleep), SIGKILL and then a second run. Verify: they fail.

## 2. Many uses in one file

- [x] 2.1 `workspace-edit.ts`: line starts once per file, binary search, text joined from parts; the same for the dropped edits of `mv`. Verify: the current unit tests pass, and a test with 16,000 edits beats 5 s (25 s before).

## 3. Unread and large files

- [x] 3.1 One 8 MB limit for the scans; a larger file counts as a use in the dependents step and gets a note in the mentions list. Verify: the large-file tests of 1.2 and a unit test over the limit.
- [x] 3.2 The tree scan and the mentions scan return what they could not read (a deleted file is not in it); `rename` and `mv` refuse, a dry run adds the note. Verify: the permission tests of 1.2, goldens for both texts.

## 4. Names

- [x] 4.1 `workspace-symbol.ts`: group the exact matches of one file by highlight, and join a type and a value by definition; `shell.ts` uses the groups in place of "one per file", and `refs`, `brief`, `hover` and `impl` answer for both halves of a pair. Verify: tests of 1.1 for `setup`, overloads, merged interface, static + instance, type + value with each command.
- [x] 4.2 `src/lsp`: give the server texts that are not on disk, for all edited files at once, past the open-file limit, with right versions afterwards. Verify: unit test with the fake server and 60 files.
- [x] 4.3 `rename.ts`: the check of references before and after, only when the new name is a word in a source file; refusal and dry-run note. Verify: tests of 1.1; a test that a fresh name sends no extra request; goldens.

## 5. mv

- [ ] 5.1 Provider hook: does a relative path in a string lead from this file to that one (extension, `.js` for `.ts`, index). Verify: unit tests per form.
- [ ] 5.2 `move-file.ts`: lines from the hook join the mentions list once, also those of the moved file. Verify: tests of 1.3, goldens.

## 6. Lock and signals

- [ ] 6.1 `src/runtime`: create a file only if it is missing, ask if a process is alive, listen to the three signals; `EIO` on stdout is not a crash. Verify: adapter tests on Node and Bun.
- [ ] 6.2 `write-lock.ts`: place (git folder, worktree, no git), wait, stale rules, take-over, note when it cannot be created. Verify: unit tests with a fake clock and a dead process id.
- [ ] 6.3 `shell.ts` holds the lock around `rename` and `mv`; `writeAll` adds the command and the temp paths to it before the write; the next run cleans up and prints the note, also with an error. Verify: the parallel and SIGKILL tests of 1.4; `git status` shows no lock.
- [ ] 6.4 `groot.ts`: a signal fires the cancel; texts, exit codes, no server sync after a signal, folders of a cancelled `mv` removed. Verify: the signal tests of 1.4 on Node and Bun.

## 7. Release and check

- [ ] 7.1 Version 0.15.0 and the CHANGELOG section `0.15.0` for D12, with this item's changes and how to move (new refusals, lists, exit codes). Verify: `groot --version`, review.
- [ ] 7.2 `docs/project-context.md`: D12 has one version, 0.15.0; item 5 keeps the cancel path of `rename` and `mv`. Verify: review.
- [ ] 7.3 Run the scratch checks of the reviews again: 20 parallel renames, the 2,001-file rename with each signal, 16,000 uses. Verify: all consistent, times in the pull request; `bun run verify` is green.
