## MODIFIED Requirements

### Requirement: Engine settings and status
The engine SHALL answer `workspace/configuration` with `diagnosticMode: workspace`, `typeCheckingMode: standard`, `autoSearchPaths: true` and, when the root has a venv, `pythonPath` of its `python`. The same `analysis` values SHALL be sent under `python.analysis` and under the engine's own section (`basedpyright.analysis` or `pyright.analysis`). Reason: the server reads a missing `autoSearchPaths` in a sent `analysis` section as `false`, so `src/` would not be an import root. It SHALL show its version and source in `groot_status` (an npm `package.json` or a pip `dist-info`; sources `override`, `venv`, `node_modules`, `PATH`). An npm script SHALL run under groot's own runtime.

#### Scenario: Status
- **WHEN** a Python tool has run
- **THEN** `groot_status` lists `py`, the root, `basedpyright · <version> (<source>)` and readiness

#### Scenario: src layout
- **WHEN** the root has `src/pkg/` and `tests/typing/t.py` (inside the config `include`) does `import pkg`, and references are asked for a class of `pkg`
- **THEN** the answer lists the uses in `tests/typing/t.py`

## ADDED Requirements

### Requirement: Files outside the program
The Python provider SHALL read the pyright config of the server root: `pyrightconfig.json` (JSON with comments) when it exists, else the `[tool.basedpyright]` table of `pyproject.toml`, else its `[tool.pyright]` table (with the `pyright` engine only `[tool.pyright]`, as pyright reads). It SHALL read only the `include` and `exclude` string lists. An entry matches a file when it names the file, a folder above the file, or a glob (`*`, `**`, `?`) that matches the file's path relative to the root or a folder above it. For the dependents step, the provider SHALL mark a Python file as isolated (see lsp-lifecycle) when the server does not load it:
- `include` has at least one entry and no entry matches the file (an empty `include` means the whole root, as in the servers); or
- an `exclude` entry matches the file; or
- the file lies under a folder whose name starts with a dot: a default exclude (`**/.*`) that basedpyright always adds, and pyright adds when no `exclude` is set. This holds also with no config.

The server searches such a file only while it is open, so the step opens it when it uses the name, within the 12-file cap and the open-file limit, and names it as `not searched` past them; a real rename then refuses, as for TS. Reason: `include` and `exclude` are the type-check scope, not the usage scope, and TS and Python treat them alike. Every other file is in the program: one group, as before.

When there is no config, the config cannot be read, it has neither `include` nor `exclude`, or an entry cannot be parsed, only the dot-folder rule marks files. On macOS and Windows, config paths match without case, as the servers do there. Configs in sub-folders are not read, because one server serves the root with the root's config. The scan and the provider's ignored folders do not change. Diagnostics SHALL NOT change: `lsp_diagnostics` reports only the files it is asked for, and the files opened by this step are not reported.

#### Scenario: Tests left out by include
- **WHEN** the root config has `include = ["src", "tests/typing"]`, and `tests/test_a.py` and `tests/test_b.py` use a class of `src/pkg`
- **THEN** `lsp_references` opens both test files and lists their uses, and `lsp_rename` edits them

#### Scenario: More isolated files than the cap
- **WHEN** 15 files outside `include` use the name
- **THEN** 12 are opened and the answer names the other 3 as `not searched` with a repeat-call hint, and a real rename refuses as for TS

#### Scenario: Excluded file
- **WHEN** the config has `exclude = ["legacy"]` and `legacy/old.py` uses the name
- **THEN** `legacy/old.py` is opened, `lsp_references` lists its uses, and `lsp_rename` edits it

#### Scenario: Dot folder
- **WHEN** `.ci/check.py` uses the name (with or without a pyright config)
- **THEN** `.ci/check.py` is opened and its uses are listed

#### Scenario: No include or exclude
- **WHEN** `pyproject.toml` has no pyright table, or its table has neither `include` nor `exclude`, or `include` is empty
- **THEN** no file outside a dot folder is isolated, and the dependents step opens nothing new for them
