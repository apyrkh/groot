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

## S6 (Python servers) and the Python benchmark

`pallets/click` at `08b803cf32ceb2ae6a772c62d5da42757a897d44` (pure Python, not installed) is the Python repo of `bench/tokens.ts` and `bench/latency.ts`:

```sh
git clone https://github.com/pallets/click spikes/.cache/click && git -C spikes/.cache/click checkout 08b803cf32ceb2ae6a772c62d5da42757a897d44
bun spikes/s6-python.ts <dir with pyright-langserver or basedpyright-langserver> <pyright|basedpyright>   # S6 on the Python fixture
```

The benchmarks use the repo's `basedpyright` dev dependency, or `GROOT_PY_SERVER_PATH`.

The agent A/B test (`bench/ab/`) runs click's own tests as a check. They need Python 3.11+ with `pytest` and click's package metadata. A one-time venv next to the clone (network once):

```sh
uv venv --python 3.11 spikes/.cache/click-venv
VIRTUAL_ENV=spikes/.cache/click-venv uv pip install pytest
VIRTUAL_ENV=spikes/.cache/click-venv uv pip install --no-deps ./spikes/.cache/click   # metadata only; the check imports src/ through PYTHONPATH
```

The check runs `PYTHONPATH=src <venv>/bin/python -m pytest -q -p no:cacheprovider tests` in a copy of the clone. The agents in the test do not get this venv.

## S7 (Java language servers)

Servers: `jdtls` (`brew install jdtls`), Oracle's NetBeans-based server (the "Java Platform Support" extension, `Oracle.oracle-java` 27.0.1; its GitHub releases have no files, so the vsix comes from Open VSX), and JDK 25 (`brew install openjdk@25`, used through `S7_JAVA_HOME`, no symlink).

```sh
mkdir -p spikes/.cache/oracle-java/x && cd spikes/.cache/oracle-java
curl -sLO https://open-vsx.org/api/Oracle/oracle-java/27.0.1/file/Oracle.oracle-java-27.0.1.vsix
(cd x && unzip -q ../Oracle.oracle-java-27.0.1.vsix) && chmod +x x/extension/nbcode/bin/nbcode.sh && cd ../../..
git clone --depth 1 --branch rel/2.26.1 https://github.com/apache/logging-log4j2 spikes/.cache/log4j   # commit dd0f9d255e24e6bcc13bd2641407a409c0524803
```

Run (the work repo: any Maven or Gradle repo, JDK 21+ for the servers):

```sh
export S7_JAVA_HOME=/path/to/jdk   # default: the brew openjdk@25 path; jdtls and the Oracle server both run on it
bun spikes/s7-java.ts all --repo /path/to/repo --anon --runs 3     # numbers only: paste results/s7-anon-<date>.json
bun spikes/s7-java.ts jdtls --repo /path/to/repo --anon --runs 3   # one server only
bun spikes/s7-java.ts all --fixture                                # Java 25 checks on spikes/fixtures/java25
```

- `--anon` prints and saves only counts, times and MB. No paths, symbol names, module or package names, or server text. Symbols are picked automatically (an interface with implementors in several modules, one method, one widely used class); pass `--sym kind:file:line:col` (0-based, repeatable) to choose.
- Other env: `S7_JDTLS` (the `jdtls` command), `S7_NBCODE` (`nbcode.sh`), `S7_LONG_MS` (cap for the first answer, default 10 min).
- Each run starts with a new data folder under `spikes/.cache/s7-data/`, so the Maven or Gradle import is part of "cold". The first ever run on a repo may also download dependencies; run it once before the measured runs. jdtls writes `.project`, `.classpath` and `.settings/` into the repo; delete them after (`git clean -n` first).
- It needs `rg`. Run it with nothing else heavy running. The first symbol takes the longest to answer on a big repo.

S7b and the Java benchmark use mockito at tag `v5.25.0`:

```sh
git clone https://github.com/mockito/mockito spikes/.cache/mockito && git -C spikes/.cache/mockito checkout 32938e6e79f1a650fff2ffe099a10b2c5cd7aee8
```

Extras (provider-interface checks: readiness timeline, file watching, server requests, `jdt://`, rename file operations, roots):

```sh
bun spikes/s7-extras.ts all all        # phases: timeline (log4j), edit, rename, roots; writes results/s7-extras-<phase>.json
```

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
bun run build && bun spikes/s13-compare.ts outline hono src Router compose      # map vs outline per file vs lsp_workspace_symbol
bun spikes/s13-compare.ts cold click src/click/core.py 3                        # time to the first outline; Java: add GROOT_JAVA_HOME=... XDG_CACHE_HOME=<scratch>
bun bench/ab/run.ts --campaign codemap                                          # the A/B run: plain, groot, groot + map (spends money)
```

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
