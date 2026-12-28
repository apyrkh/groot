# Proposal

## Why

Each agent that builds or reviews a change writes its own scripts to compare two builds of groot. In D12 such scripts and measurements took 198 minutes, the biggest part of the time in commands, and the reviewer often did the work of the builder again. The scripts are lost after the session.

## What Changes

- New `bun bench/compare.ts`: it compares the build of a git ref (default `origin/main`) with the build of this checkout, on one or more real repos.
- It reports four things: which answers differ, the median time of each command, whether repeated renames give the same result, and whether renames are correct against the TypeScript 6 language service.
- It never writes to the repo that it reads: it works on a copy.
- The skills `dev-build` and `dev-ship` name it. The reviewer runs it once and does not repeat the other proofs of the builder.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `benchmark`: new "Comparison of two builds" and "The compared repo stays as it is".

## Impact

`bench/compare.ts`, its test in `test/bench/`, `bench/README.md`, `.claude/skills/dev-build/SKILL.md`, `.claude/skills/dev-ship/SKILL.md`. No change in `src/`, no new dependency, no CHANGELOG entry.
