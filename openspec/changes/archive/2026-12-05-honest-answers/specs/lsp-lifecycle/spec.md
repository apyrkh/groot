## ADDED Requirements

### Requirement: Supported list without frozen languages
The `(supported: <list>)` part of `no provider for .<ext>` SHALL list the extensions of the providers that are not frozen (since D9: TypeScript and JavaScript). A frozen provider (Python, Java) SHALL still serve its files; it is only left out of the list. When every provider is frozen, the list SHALL name all of them.

#### Scenario: A Markdown file
- **WHEN** `groot outline README.md` runs with the TS, Python and Java providers
- **THEN** the error is `README.md — no provider for .md (supported: .ts .mts .cts .tsx .js .mjs .cjs .jsx)` and does not name `.py`, `.pyi` or `.java`

#### Scenario: A Python file is still served
- **WHEN** `groot outline app.py` runs and a Python server is installed
- **THEN** the outline is printed as before
