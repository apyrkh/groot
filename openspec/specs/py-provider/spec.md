# py-provider Specification

## Purpose
The `py` language provider serves Python files through basedpyright (default) or pyright, found in the project venv, `node_modules` or PATH and never bundled, so every groot tool works on Python with no language code in the core.

## Requirements

### Requirement: Python files
The `py` provider SHALL claim `.py` and `.pyi` with language id `python`, treat a workspace as one project (a constant project key), ignore `.venv`, `venv`, `__pycache__`, `node_modules`, `site-packages` and tool caches, and use `pyproject.toml`, `pyrightconfig.json`, `setup.py` and `setup.cfg` as root markers.

#### Scenario: Routing with the TS provider
- **WHEN** both providers are registered
- **THEN** `a.ts` goes to `ts`, `a.py` and `a.pyi` to `py`, and an unknown extension lists all supported ones

### Requirement: Server discovery
The provider SHALL find the server in this order: `GROOT_PY_SERVER_PATH`, `.venv/bin`, `venv/bin`, `node_modules/.bin`, PATH. It SHALL NOT bundle one. It SHALL try `basedpyright` first and `pyright` second (both when installed), or only the one named by `GROOT_PY_ENGINE`. A `pyright-langserver` link that belongs to the `basedpyright` npm package SHALL NOT count as pyright. When none is found the error SHALL be one line that names the places checked and says `pip install <name> (or npm i -D <name>)`.

#### Scenario: Order
- **WHEN** a server exists in `.venv/bin`, `node_modules/.bin` and PATH
- **THEN** the `.venv/bin` one is started

#### Scenario: Alias script of the other package
- **WHEN** `GROOT_PY_SERVER_PATH` or a `node_modules/.bin` shell shim points at a script of the `basedpyright` npm package (also its `pyright-langserver` alias)
- **THEN** the engine is basedpyright, and a shim is started as the package's script under groot's runtime

#### Scenario: Missing
- **WHEN** no server is found
- **THEN** the tool error is one line with the install hint

### Requirement: Engine settings and status
The engine SHALL answer `workspace/configuration` with `diagnosticMode: workspace`, `typeCheckingMode: standard` and, when the root has a venv, `pythonPath` of its `python`. It SHALL show its version and source in `groot_status` (an npm `package.json` or a pip `dist-info`; sources `override`, `venv`, `node_modules`, `PATH`). An npm script SHALL run under groot's own runtime.

#### Scenario: Status
- **WHEN** a Python tool has run
- **THEN** `groot_status` lists `py`, the root, `basedpyright · <version> (<source>)` and readiness

### Requirement: Tools on Python
`lsp_definition` (all kinds), `lsp_references`, `lsp_hover`, `lsp_rename`, `lsp_diagnostics`, `outline`, `symbol_brief` and `lsp_workspace_symbol` SHALL work on a Python workspace, with goldens on the Python fixture. Outline SHALL hide import bindings and label `__init__` `constructor`, class variables `field` and module `UPPER_CASE` names `constant`. A new name SHALL be a Python identifier and not a keyword. Python code SHALL live only in the provider.

#### Scenario: Cross-file rename
- **WHEN** a function used in two other modules is renamed
- **THEN** all edits are applied and references afterwards use the new name

#### Scenario: Implementations
- **WHEN** `kind: implementation` is asked for a base class method
- **THEN** the subclass methods are listed (basedpyright)

#### Scenario: pyright has no implementation support
- **WHEN** pyright serves the workspace and `kind: implementation` is asked
- **THEN** the call fails with the "no implementation support" line
