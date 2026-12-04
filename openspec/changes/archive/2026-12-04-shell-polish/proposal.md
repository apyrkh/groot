## Why

Two reviewers of the `groot` shell command (PR #78) and the config-less JavaScript fix (PR #81) left weak points open before the 0.7.0 release. The user asked on 2026-12-04 to fix them.

## What Changes

- **Name lookup is complete within a stated bound.** The shell asked the server for 100 symbols and kept the exact names after that cut, so a common name lost matches. Now the exact names are kept before any cut. When the server's own answer was cut inside the exact names, the list says "at least <n> ... the search was cut", and no command (a `rename` too) runs from it.
- **File-only fallback is honest.** It checks up to 200 matches in the file. Past that bound it says how many it checked and asks for `file:line`; it never says "no use" for a file it did not read to the end.
- `--offset 0` is accepted.
- Error text of a tool names paths from the working directory, as the shell's own errors do.
- The characters of a name move behind the language provider (`identifierChars`; TypeScript and JavaScript: `\w$`).
- `lsp_workspace_symbol` in a root with no project config: the "files not opened" note and the "workspace too large" note are both shown; the first has a shorter wording.

MCP output for configured projects does not change. The text of `lsp_workspace_symbol` changes only in a root with no project config (the shorter note, and the second line when both limits apply).

## Capabilities

### Modified Capabilities

- `shell-command`: flags, name resolution, ranking and list, output and exit codes.
- `workspace-symbol`: the warm-up notes.

## Impact

- Code: `src/shell/`, `src/groot.ts`, `src/tools/workspace-symbol.ts` (data only: `exact`, `exactCut`), `src/tools/format/workspace-symbol.ts`, `src/core/workspace.ts`, `src/providers/types.ts`, `src/providers/ts/`, `src/lsp/server-handle.ts`.
- Tests: new stub-core tests, real-server tests in `test/shell/resolve.test.ts`, one new golden (`list-cut`), one golden updated (`errors-flags`).
