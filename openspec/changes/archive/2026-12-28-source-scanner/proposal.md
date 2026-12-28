# Proposal

## Why

`groot outline --exports` says "no exports" for a file with exports, when a regex or JSX text above them holds a backtick. groot reads TypeScript source with five small scanners of its own, and none of them knows regex literals or JSX text. The language server has already parsed the same file.

This is the second half of D12 item 3 (3h), split from `honest-answers-2`: that change is about what groot searched, this one is about how it reads one file.

## What Changes

- **Exports come from the server's ranges.** groot finds the word `export` in the text and asks the server which statement starts there. Text in a string, a template, a comment or JSX is no statement, so it is never read. Also found now: `export` on a line of its own, and a second `export` on one line.
- **A list with a comment inside** keeps all its names.
- **Signatures, function values and interface heads** use one shared scanner that knows strings, templates, comments and regex literals. `def --no-body` no longer prints the body after `re = /[(]/`.
- **`impl`** finds the object literal around a member by the server's ranges, not by counting braces from the start of the file.
- **When the server gives no ranges, the answer says so** and never says "no exports".

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ts-provider`: exports in the outline, nameless object literals; new: regex literals and comments in a declaration.
- `outline`: the exports view without ranges.
- `read-tools`: which members of an interface `hover` lists.

## Impact

- Code: `src/providers/ts/` (`outline.ts`, `signature.ts`, `implementations.ts`, a new `scan.ts`), `src/tools/` (`outline.ts`, `test-calls.ts`, `definition.ts`, a new `ranges.ts` with the range request that `test-calls.ts` has today), `src/providers/types.ts`.
- One more server request for a file that has the word `export`: about 2 ms.
- No new dependency and no larger package.
- D12 item 4 (`test-all-forms`) uses `ranges.ts`. It also takes test names, so this change does not touch their parsing.
