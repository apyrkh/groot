# Proposal

## Why

Three reviews of 0.14.0 found that `rename` and `mv` can damage code: they can leave a half-written tree, mix two renames, apply an incomplete edit, or change what the code means, and say "applied". Safe refactors are the main KPI, so this comes first in D12.

## What Changes

- **One write at a time.** A `rename` or `mv` waits for another one in the same root, so parallel agents do not mix names.
- **An interrupt never leaves a mix.** SIGINT, SIGTERM or SIGHUP before the write: nothing is written. During the write: groot finishes it, then exits with 128 plus the signal number. After SIGKILL, the next `rename` or `mv` removes the temp files and says that the tree may be mixed.
- **Files that are not read count.** The size limit goes from 1 MB to 8 MB, a larger file counts as a possible use, and a source file or folder that cannot be read refuses the write.
- **BREAKING: a rename to a name that is in use is refused** when the language server shows that a place would change its meaning (`limit` → `max` with a parameter `max`). `--dry-run` still shows the edits.
- **BREAKING: two symbols of one name in one file are listed** (exit 2) instead of taking the first, for every command with a name. A type and a value with one name (`const User` + `type User`) stay one match, and `refs`, `brief`, `hover` and `impl` now answer for both.
- **`mv` lists relative paths in strings** that the server does not update: `vi.mock("./math")`, `jest.mock`, `require.resolve`, also inside the moved file.
- **`rename` is fast with many uses in one file**: 16,000 uses took 32 s.
- Version 0.15.0, one CHANGELOG section for all of D12.

## Capabilities

### New Capabilities
- `file-writes`: rules for every command that writes: one at a time, interrupts, leftovers of a killed run.

### Modified Capabilities
- `rename`: new name in use, unread and large files, time with many uses; "Text mentions not renamed" (size limit).
- `file-move`: relative paths in strings, unread files.
- `shell-command`: "Name resolution", "Output and exit codes"; new "Same name twice in one file".
- `read-tools`: "Text mentions in files no server reads" (size limit).

## Impact

- Code: `src/core/` (`write-files.ts`, `workspace-edit.ts`, `dependents.ts`, `mentions.ts`, `tool-core.ts`, a new `write-lock.ts`), `src/tools/` (`rename.ts`, `move-file.ts`, `workspace-symbol.ts`), `src/shell/shell.ts`, `src/groot.ts`, `src/lsp/` (open files with a text that is not on disk), `src/providers/` (one hook for module paths), `src/runtime/` (three small functions).
- Answers: new refusals and notes, more lists with exit 2, exit codes 129, 130 and 143.
- No new dependency, no config, no daemon.
