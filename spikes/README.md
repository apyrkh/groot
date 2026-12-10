# Spikes (engine-spikes)

Throwaway scripts that answer S1-S4 from `docs/project-context.md` A7. Not shipped:
the root `files` list is `["dist"]`, and nothing here is a root dependency.
Results are raw JSON in `results/`; the summary is in A4 and A7.

## Setup

```sh
bun install --cwd spikes          # engines + typescript@6 + typescript@7 (alias "typescript7")
```

Real repos are cloned into `spikes/.cache/` (gitignored) and pinned by SHA:

| id | repo | SHA | shape |
|---|---|---|---|
| `hono` | https://github.com/honojs/hono | `717dc17cb80bff270ddc557614fe3c3e1b916a1f` | single package, 293 TS files in `src`, local `typescript@6.0.3`, tsconfig solution with references (build + spec) |
| `tse` | https://github.com/typescript-eslint/typescript-eslint | `904973196321a8b480ae4da7414c7dfbd2dbc9ac` | pnpm monorepo, ~19 packages, `tsconfig.json` with project `references` between packages, local `typescript@6.0.2` |

```sh
cd spikes/.cache
git clone https://github.com/honojs/hono hono && git -C hono checkout 717dc17cb80bff270ddc557614fe3c3e1b916a1f
git clone https://github.com/typescript-eslint/typescript-eslint tse && git -C tse checkout 904973196321a8b480ae4da7414c7dfbd2dbc9ac
(cd hono && npx -y pnpm@12.6.0 install --frozen-lockfile --ignore-scripts)
(cd tse && npx -y pnpm@12.22.0 install --frozen-lockfile --ignore-scripts)
```

## Run

```sh
bun spikes/lib/groundtruth.ts hono && bun spikes/lib/groundtruth.ts tse   # results/groundtruth-*.json
bun spikes/s1-engine-bakeoff.ts 5            # S1: 5 cold runs per engine per repo, size, TS 7 caveat
bun spikes/s1-crosspackage.ts 3              # S1 extra: cross-package references and the "open a dependent file" fix
bun spikes/s2-readiness.ts 10                # S2: 10 cold poll runs + 10 cold algorithm runs per engine per repo
bun spikes/s3-runtime-parity.ts all 20       # S3: bun/bun-spawn, node/node-cp, bun/node-cp, then compare
bun spikes/s4-tsgo.ts all 5                  # S4: tsgo (TS 7) vs ts-ls: bakeoff, readiness, config, ts7 (phases can run alone)
S4_OUT=s9-darwin bun spikes/s4-tsgo.ts bakeoff 3   # S9 Q1/measures: the S4 phases again, results as s9-<os>-*.json
bun spikes/s9-tsgo-default.ts parity|code-actions|config|diagnostics|cost [runs]   # S9: tsgo as the default on TS 6 workspaces
S9_TSC=$PWD/node_modules/typescript/bin/tsc UPDATE_GOLDEN=1 bun test --preload ./spikes/s9/preload-tsgo.ts test/tools   # S9 Q3: tool goldens on tsgo; git diff test/tools/golden, then git checkout it
bun run build && bash spikes/s9/install-size.sh > spikes/results/s9-install-<os>-<cpu>.json   # S9 Q2: install size via npx and bunx
bun spikes/s11-move-symbol.ts                # S11: move a symbol to a new file through code actions, judged by the repo's own tsc (works in copies of the clones; set S11_DIR_HONO / S11_DIR_TSE to use other clone dirs)
```

`npm-pack-baseline.json` is the `npm pack --dry-run` file list from `main`. Compare it with
`npm pack --dry-run --json --ignore-scripts` after `bun run build`.

## Notes

- Ground truth uses one whole-repo TS program (paths-mapped for `tse`) and symbol identity.
  It does not count JSDoc `{@link}` mentions; the servers do. Those are reported as `DocExtra`, not errors.
- Timing runs are not isolated from the OS file cache. "Cold" means a new server process.
- Run spikes one at a time. They compete for CPU.

## S6, S7 and S10 (Python and Java)

The Python and Java spikes (S6, S7, S7b, S7 extras, S10) and the click and mockito bench tasks were removed on 2026-12-05 by the owner's decision, with Python and Java support. Their results stay in `results/`; the code is in the git history and the tag `v0.7.0`.

The mixed spikes S8 and S12 keep their Python and Java branches as history. `basedpyright` is no longer a dev dependency: to run them with `all`, install it by hand (`bun add -d basedpyright`, not committed) and have jdtls on PATH, or name a TS server.

## S8 (file-rename): `workspace/willRenameFiles` per engine

Tiny built-in fixtures (TS, Python, Java) in `spikes/.cache/s8/`. Asks each server for a move of a file no one imports, a move to another folder, a rename in place and a folder rename, and records the edits (nothing is applied). Upstream `pyright` is fetched once into `spikes/.cache/s8-pyright` (`npm i pyright`).

```sh
bun spikes/s8-file-rename.ts all       # or one of: ts-ls tsgo basedpyright pyright jdtls; writes results/s8-file-rename.json
```

## vue (A/B task `vue-fix-imports`)

```sh
mkdir -p spikes/.cache/vue && cd spikes/.cache/vue && git init -q && git remote add origin https://github.com/vuejs/core
git fetch -q --depth 1 origin ce70d74e973e9a0e48af3d828955d592a0dfb979 && git checkout -q FETCH_HEAD
npx -y pnpm@12.25.1 install --frozen-lockfile --ignore-scripts
```

## S12 (code actions for imports)

```sh
bun spikes/s12-code-actions.ts all       # ts-ls, tsgo, basedpyright, jdtls on tiny fixtures
git clone https://github.com/vuejs/core <dir> && git -C <dir> checkout ce70d74e973e9a0e48af3d828955d592a0dfb979
bun spikes/s12-code-actions-vue.ts <dir> all   # ts-ls and tsgo after a code move in vue (no install needed)
```

## S13 (code-map-spike): a tree-sitter map of a folder, no language server

Runtime: `web-tree-sitter` (wasm) with the grammar wasm files of `@vscode/tree-sitter-wasm` (TypeScript, TSX, JavaScript, Python, Java). No native build, no install scripts; the same code runs under Bun and Node.

```sh
bun spikes/s13-code-map.ts <repo root> [folder] [--budget 5000] [--stats]   # the map as plain text; --stats prints times to stderr
node spikes/s13-code-map.ts <repo root> [folder]                      # the same under Node 24 (type stripping)
bun spikes/s13/levels.ts <repo root> <folder>...                            # tokens of each degrade level
```

- Files: `git ls-files -co --exclude-standard` in a git repo, else a walk that skips `node_modules`, `dist` and dot folders. Test and fixture files are one count per folder.
- Degrade order when the map does not fit the budget: full (signatures, methods with signatures) → method names only → no method lists → names only, one line per file → exported names only → folder counts. The last line says the level and what was left out, with counts.
- `spikes/s13/server.ts` is a spike-only MCP proxy for the A/B map arm: it runs groot as shipped and adds one tool, `code_map`.

Measures (results in `results/s13-*`):

```sh
bash spikes/s13/install-size.sh > spikes/results/s13-install-<os>-<cpu>.json   # packed tarball via npx and bunx, empty caches
bash spikes/s13/build-time.sh 3 spikes/.cache/hono spikes/.cache/tse spikes/.cache/vue > spikes/results/s13-build-time.jsonl
bun spikes/s13/quality.ts spikes/.cache/<repo>...                               # parse errors, cut signatures, biggest files
bun bench/ab/run.ts --campaign codemap                                          # the A/B run: plain, groot, groot + map (spends money)
```

`spikes/s13-compare.ts` (map vs outline per file vs `lsp_workspace_symbol`, and the time to the first outline) was removed on 2026-12-10 (change `fit-habits`): it ran groot through the MCP client `bench/client.ts`, which `shell-only` removed. Its results stay in `results/s13-*`; the code is in the git history.

The worktree needs `spikes/.cache` (a link to the main checkout's clones is fine).

## S18 (map-recheck): the code map as a shell command

```sh
bun spikes/s18-orientation.ts --until 2026-12-04T13:00:00Z --out spikes/results/s18-orientation.json   # local transcripts, counts only
bun spikes/s18-map.ts [folder] [--budget 4000] [--source lsp|tree-sitter] [--stats]   # `groot map` prototype; root = nearest .git
bun spikes/s18-sources.ts 3                                                          # both sources on hono src and tse estree, cold
bun run build && bun spikes/s18-probe.ts <private repo> <work dir> 3 3               # live probe, 3 arms x 3 tasks x 3 (spends money)
bun spikes/s18-probe.ts <private repo> <work dir> --recount                          # counts again from the saved streams
bun spikes/s18-summary.ts spikes/results/s18-grades.json                             # per-arm sums and the verdict by the rule
```

- `spikes/s18/groot` is the dispatcher the probe puts on PATH: `map` goes to the prototype, every other command to `dist/groot.js`.
- `spikes/s18/render.ts` degrades per folder (the biggest folder drops one level at a time); `spikes/s18/map-lsp.ts` gets the symbols from the language server through groot's own core, one `documentSymbol` per file.
- Answers, streams and the grading key stay in the work dir (private); only counts are committed.

## S19 (extra-server-spike): an extra language server through a generic path

```sh
bun run build && bun spikes/s19-extra-server.ts all        # every phase; writes results/s19-extra-server.json (about 3 minutes: three cells wait for 15 s, 30 s and 40 s timeouts; `S19_FAST=1` skips the two long ones of the bad-server phase)
bun spikes/s19-extra-server.ts q1|combine|cost|sync|bad|q4|today [runs=5]   # one phase; it replaces only its own part of the result file
```

- The script builds a scratch project (TSX + a CSS Module + a tokens CSS file) in `spikes/.cache/s19/proj` and runs `npm install` there once for the pinned servers (`cssmodules-language-server@1.5.2`, `css-variables-language-server@2.8.4`). Nothing is added to this repo's dependencies.
- The servers run through groot's own core and tools (`src/` is imported): a generic provider made from "name + extensions + command", next to the TypeScript provider.
- `spikes/s19/fake-server.mjs` is a fake language server for the bad-server phase (exits at start, never answers `initialize`, never answers a request, answers late).
- Phases: `today` (groot 0.7 in the shell), `q1` (CSS Modules alone), `combine` (three ways to join two answers), `cost`, `sync`, `bad`, `q4` (CSS variables alone).
