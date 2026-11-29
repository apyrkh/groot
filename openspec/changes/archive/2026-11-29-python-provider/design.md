## Context

See proposal.md. The `LanguageProvider` and `Engine` interfaces were built for TypeScript but carry no TypeScript in the core, so the item is mostly a new provider plus two measured quirks of the Python servers.

Measured (S6 in C3 of `docs/project-context.md`; basedpyright 1.40.2, pyright 1.1.414, fixture and `pallets/click`):

- Both servers answer definition, typeDefinition, references, rename (with prepare), hover, documentSymbol, workspaceSymbol, callHierarchy and pull diagnostics. Only basedpyright has `textDocument/implementation`.
- Cold start to the first correct definition: fixture 282 ms (pyright) vs 262 ms (basedpyright); click 700-770 ms vs 330 ms. Load of the whole workspace on click about 1.8 s; RSS 370-396 MB on both.
- By default (`openFilesOnly`) rename, `workspace/symbol` and cross-file references see only files the server has parsed. `diagnosticMode: "workspace"` fixes this once the load has ended.
- References and implementation requests are reported as `Finding references` / `Finding implementations` progress.
- `typeCheckingMode` as a language-server setting does not override a `[tool.pyright]` section; basedpyright's default mode (`recommended`) is noisy.
- The `basedpyright` npm package also installs `pyright` and `pyright-langserver` links.

## Goals / Non-Goals

**Goals:**

- `py` provider with basedpyright default, pyright fallback, discovery per C2, no bundled server.
- All tools pass on a Python fixture with goldens; warm p50 under 300 ms; CI runs it.
- No language names in tool or core code. The only core change is a generic readiness hook.

**Non-Goals:**

- No polyglot auto-detect, no config file, no bundled Python server, no virtualenv creation.
- No Windows `Scripts` directories (Windows is untested).
- No change to tool schemas or the guide text.

## Decisions

- **Default basedpyright**, fallback pyright (`GROOT_PY_ENGINE` to choose). Reason: `kind: implementation`, faster cold start on click, same memory.
- **Discovery** finds each engine separately and builds the engine list from what is installed, so a missing basedpyright does not log a failed-start warning when pyright is there. When nothing is found one engine fails with the install hint.
- **Workspace mode** instead of opening dependents: Python files are one project (`projectKey` is constant), so the A5 "open dependents" step opens nothing; the server loads all files itself. For large repos this costs a background load (click: 1.8 s, 380 MB); the readiness cap of 15 s still applies and the answer says "warming up" when it is hit.
- **`ignoreProgress` hook** (generic, optional) instead of a lower `quietMs` for Python: a lower quiet period would also make the first load end too early.
- **Version and source** are read from the install (npm `package.json`, pip `dist-info`) instead of running `--version`, which costs a process start.
- **Routing**: no change. `ProviderRegistry.providerFor` picks by extension, and workspace-wide tools ask every provider that has files, so TS and Python in one repo work without a detector (v0.3).

- **Stray files** (review): a workspace-wide search skips a language with no project marker when another language has one (generic, in `tool-core`). A TS repo with a few `.py` scripts then starts no Python server on every `lsp_workspace_symbol` call.
- **npm installs** (review): a `.bin` shell shim (pnpm, cmd-shim) is resolved to the package's `bin` script, which runs under groot's runtime; an override script gets its engine from the owning `package.json`.

## Decisions without the user

- Default server: basedpyright (S6). Pyright is the fallback, not an opt-in.
- Env vars `GROOT_PY_ENGINE` and `GROOT_PY_SERVER_PATH` (C6 allows new vars for the Python engine).
- `node_modules/.bin` is searched too (§1 says project server first); venv comes before it.
- `typeCheckingMode: standard` and `diagnosticMode: workspace` are sent as settings; a project config still wins for the first.
- `basedpyright` is a dev dependency, pinned by the lockfile, only for tests, benchmarks and CI. Not in `dependencies`; `npm pack` contents are unchanged.
- The fixture pins `typeCheckingMode = "standard"` in its `pyproject.toml` so goldens do not carry basedpyright's `recommended` warnings.
- Benchmark repo: `pallets/click` at a pinned commit, not installed (the server reads the source tree). Rename is benchmarked on the fixture.
- Base-class declarations are listed in `kind: implementation` results (basedpyright returns them; TS servers do not). Kept raw: filtering would need a core change for one server.
- Outline labels: `constructor` for `__init__`, `field` for class variables and `self` attributes, `constant` for `UPPER_CASE`.
- A workspace-wide search skips a language with no project marker when another language has one (stray scripts). A language without markers in a repo of another is then not searched by `lsp_workspace_symbol`.
- `build` and `dist` are not ignored for Python (real packages have such directories, for example `pip/_internal/operations/build`).
- Warm-up for `lsp_workspace_symbol` is the standard one-file step; no `workspaceSymbolPerProject` flag, because workspace mode loads every file.

## Risks / Trade-offs

- Workspace mode loads and checks the whole workspace: memory and time grow with repo size (370 MB, 1.8 s on a 17-file, 12.8k-line package; not measured on a very large repo).
- pyright (without `based`) has no implementation support.
- A venv created elsewhere (for example `.tox`, `uv` in another path) is not found; the PATH lookup or `GROOT_PY_SERVER_PATH` covers it.
