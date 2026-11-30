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
The Python provider SHALL read the pyright config of the server root: `pyrightconfig.json` (JSON with comments) when it exists, else the `[tool.basedpyright]` table of `pyproject.toml`, else its `[tool.pyright]` table. It SHALL read only the `include` and `exclude` string lists. An entry matches a file when it names the file, a folder above the file, or a glob (`*`, `**`, `?`) that matches the file's path relative to the root. For the dependents step, the provider SHALL sort each Python file under the root into one of three kinds:
- **excluded:** an `exclude` entry matches it, or it lies under a folder whose name starts with a dot (a pyright default exclude). Such a file SHALL NOT be opened. When it uses the name, the answer SHALL name it as excluded by config (see read-tools), and it SHALL NOT block a real rename. Reason: `exclude` usually holds vendored or generated code that must not be edited.
- **isolated:** `include` is set, no `include` entry matches it, and it is not excluded. The server searches such a file only while it is open, so it SHALL be isolated (see lsp-lifecycle): opened when it uses the name, within the 12-file cap and the open-file limit, and named as `not searched` past them. Reason: `include` is the type-check scope, not the usage scope.
- **in the program:** every other file; one group, as before.

The provider SHALL skip `build`, `dist` and `.eggs` folders in the scan, as it already skips venvs, `site-packages`, `node_modules` and caches. When there is no config, the config cannot be read, or an entry cannot be parsed, that config marks no file (today's behavior). Configs in sub-folders are not read, because one server serves the root with the root's config. Diagnostics SHALL NOT change: `lsp_diagnostics` reports only the files it is asked for, and the files opened by this step are not reported.

#### Scenario: Tests left out by include
- **WHEN** the root config has `include = ["src", "tests/typing"]`, and `tests/test_a.py` and `tests/test_b.py` use a class of `src/pkg`
- **THEN** `lsp_references` opens both test files and lists their uses, and `lsp_rename` edits them

#### Scenario: More isolated files than the cap
- **WHEN** 15 files outside `include` use the name
- **THEN** 12 are opened and the answer names the other 3 as `not searched` with a repeat-call hint, and a real rename refuses as for TS

#### Scenario: Excluded vendored file
- **WHEN** the config has `exclude = ["vendor"]` and `vendor/lib.py` uses the name
- **THEN** `vendor/lib.py` is not opened, the answer names it as excluded by config, and a real rename goes on and does not edit it

#### Scenario: No include or exclude
- **WHEN** `pyproject.toml` has no pyright table, or its table has neither `include` nor `exclude`
- **THEN** no file is isolated or excluded, and the dependents step opens nothing new
