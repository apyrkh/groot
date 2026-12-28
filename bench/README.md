# Benchmark

- `bun run build && bun bench/tokens.ts`: the token benchmark. The method is in [docs/BENCHMARKS.md](../docs/BENCHMARKS.md).
- `bun bench/shell-check.ts`: size comparison of the shell output.
- `bench/ab/`: A/B runs with a model.

## Pinned clones

The scripts read real repos from `bench/.cache/`, which git ignores. A script skips the tasks of a missing clone, or stops.

| id     | repo                                                   | commit                                     |
| ------ | ------------------------------------------------------ | ------------------------------------------ |
| `hono` | https://github.com/honojs/hono                         | `717dc17cb80bff270ddc557614fe3c3e1b916a1f` |
| `tse`  | https://github.com/typescript-eslint/typescript-eslint | `904973196321a8b480ae4da7414c7dfbd2dbc9ac` |
| `vue`  | https://github.com/vuejs/core                          | `ce70d74e973e9a0e48af3d828955d592a0dfb979` |

Setup, from the repo root:

```sh
mkdir -p bench/.cache && cd bench/.cache
git clone https://github.com/honojs/hono hono && git -C hono checkout 717dc17cb80bff270ddc557614fe3c3e1b916a1f
git clone https://github.com/typescript-eslint/typescript-eslint tse && git -C tse checkout 904973196321a8b480ae4da7414c7dfbd2dbc9ac
git clone https://github.com/vuejs/core vue && git -C vue checkout ce70d74e973e9a0e48af3d828955d592a0dfb979
(cd hono && npx -y pnpm@12.6.0 install --frozen-lockfile --ignore-scripts)
(cd tse && npx -y pnpm@12.22.0 install --frozen-lockfile --ignore-scripts)
(cd vue && npx -y pnpm@12.25.1 install --frozen-lockfile --ignore-scripts)
```

In a git worktree, `bench/.cache` can be a link to the clones of the main checkout.
