## 1. Reproduce and measure

- [x] 1.1 Generated monorepos (20, 40, 80, 160 packages) and typescript-eslint: time and peak RSS per budget
- [x] 1.2 `scripts/` outside every `include`: `no symbol named`; a second declaration made the rename write into one of two
- [x] 1.3 Where the code walks the tree: `scanTree` (warm-up, dependents, mentions); the disk-change scan and the workspace-symbol result filter are not searches

## 2. Build

- [x] 2.1 `oneShot` core option, load budget (open files, projects, dependent files), shell bin sets it
- [x] 2.2 One-shot wording of notes and refusals; `--dry-run`
- [x] 2.3 Warm-up opens isolated files that hold the query in a root with configs
- [x] 2.4 `Runtime.gitFileList` and the git-aware `scanTree`

## 3. Tests and verify

- [x] 3.1 Real shell tests that fail on the old code (30 and over-budget importers, unowned file, `.gitignore`), scan and notes unit tests
- [x] 3.2 `bun run verify` green; no MCP golden changed
