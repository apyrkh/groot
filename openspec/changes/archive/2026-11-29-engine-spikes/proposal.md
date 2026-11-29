## Why

Build item 3 (`lsp-core`) depends on three open questions: which TS engine is the default, how to know a server is ready, and whether Bun and Node talk to a child process the same way. Locked decision §1 says the default engine is "proposed, confirmed by spike S1". We must test these before we build on them.

## What Changes

- Add three spike scripts in `spikes/` (not in `src/`): S1 engine bake-off, S2 readiness signals, S3 runtime parity (docs/project-context.md A7).
- Add a small shared helper in `spikes/` (a minimal LSP client and a timing and memory recorder) used by the spikes only.
- Add `spikes/package.json` with its own lockfile. It installs `typescript-language-server`, `@vtsls/language-server` and the TypeScript versions the spikes need. The root `package.json` and the npm package do not change.
- Pin two real repos (one single package, one monorepo with project references) and clone them into a gitignored cache, not into the repo history.
- Commit the raw results as small JSON files in `spikes/results/`.
- Write the results into `docs/project-context.md` A4 and A7. This is the "done" signal from A8.
- If a spike shows a different default engine is better, the work stops and asks the user. A4 and §1 are not changed by this change on their own.

## Capabilities

### New Capabilities
- `engine-spikes`: rules for the spike scripts: where they live, that they stay out of the shipped package, and that their results are recorded.

### Modified Capabilities

## Impact

- New: `spikes/` (scripts, own `package.json` and lockfile, results), `.gitignore` entry for the spike cache.
- Changed: `docs/project-context.md` A4 and A7 (results only).
- No change to `src/`, to the root dependencies, to `bun run check`, or to `npm pack` contents.
- Needs network access to clone public repos and install public npm packages. No accounts or secrets.
