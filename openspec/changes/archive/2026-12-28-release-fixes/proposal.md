# Proposal

## Why

An acceptance test of 0.15.0 on real projects found one bug that writes wrong code and several answers that send an agent the wrong way. Safe refactors are the main KPI, so these are fixed before the release.

## What Changes

- **`rename` of a class never writes a swapped pair.** For a class, the TypeScript server gives `const { Boom: Crash } = lib` where `{ Crash: Boom }` is right, and `{ Crash: Boom }` for an object literal where `{ Boom: Crash }` is right. groot checks each such place with the server and turns it, or refuses.
- **A kept old name comes with a command that works**, with the column after the write.
- **`mv` lists the paths that break and no others**: paths with a query (`./main.tsx?page=1`) and paths to other files (`./panel.css`) count; a path that still leads to its file, or to another file, does not; nor does the plain word when the file has a common name.
- **`impl T` leaves out values whose type only contains `T`** (`const r: Tool[] = []`).
- **`mv x.ts src/sim/` moves into the folder.**
- **A wrong name gives the closest names**, at most 3. None is run.
- **A path in another project** gives the command to run there.
- **`brief`** names the test around a call, and counts the uses that are no calls.
- **Notes**: no note about edits that change nothing; one or two unread files are named.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `rename`: the sides of a kept name, the command after it.
- `file-move`: which paths are listed, a folder as the target, no note for unrelated edits.
- `read-tools`: `impl`, names of unread files.
- `ts-provider`: values that only hold a type.
- `symbol-brief`: tests as callers, uses that are no calls.
- `shell-command`: closest names, paths in another project.

## Impact

`src/tools` (`rename`, `name-in-use`, `move-file`, `symbol-brief`, `definition`), `src/core/mentions.ts`, `src/shell`, `src/providers/ts`, goldens, CHANGELOG. No new dependency.
