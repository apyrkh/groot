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
