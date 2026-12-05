## Why

On 2026-12-05 the owner decided to remove the frozen Python and Java support. groot now targets full-stack web on the JS/TS stack: TypeScript, JavaScript and TSX through a language server, and structure for CSS, HTML and JSON. Python and Java were frozen in D9 and only hidden by a `frozen` flag; their code, tests, CI job, env vars and dev dependency still cost build time, test time and reading time. The code stays in git history and in the `v0.7.0` tag.

## What Changes

- **BREAKING:** `.py`, `.pyi` and `.java` files are no longer served. A call on such a file gets the usual `no provider for .<ext> (supported: …)` error. The env vars `GROOT_PY_ENGINE`, `GROOT_PY_SERVER_PATH`, `GROOT_JDTLS_PATH` and `GROOT_JAVA_HOME` are gone.
- The `frozen` flag on `LanguageProvider` and its filter in the registry are removed: the supported list is every provider's extensions.
- Generic hooks that only Python or Java used, and that TypeScript, the structure providers and the planned extra servers do not use, are removed (see design, Decision 2). The provider seam itself (`LanguageProvider`, `Engine`, `StructureProvider`, the registry) stays.
- Tests, fixtures, goldens, the manual CI workflow `frozen.yml`, the `test:frozen` script and the `basedpyright` dev dependency go.
- Runnable bench tasks and spikes that only work on Python or Java go; written results stay.
- Specs, `docs/project-context.md` (current rules only), `CLAUDE.md` and README lines that become false are updated.

## Inventory (discovery, 2026-12-05, before the change)

Only for Python or Java:
- `src/providers/py/` (4 files, 633 lines), `src/providers/java/` (2 files, 253 lines), their wiring in `src/boot.ts` with 4 env vars.
- Tests: `test/providers/{py,py-config,java,disk-changes}.test.ts`, `test/tools/{python,java}.test.ts` (the frozen real-server tests), 39 goldens `test/tools/golden/{py,java}-*.txt`, fixtures `test/fixtures/{python,py-layout,java}`, Python/Java cases in about 20 mixed test files (e2e, present, registry, one-call-engines, config-files, wording, format, workspace-edit, write-files, rename-move, format-rename, move-file, external-source, fixture-helpers, bench tests).
- CI: `.github/workflows/frozen.yml` (manual job with Python 3.12, JDK 25 and a pinned jdtls download). `package.json`: the `test:frozen` script, the ignore patterns in `test`, the dev dependency `basedpyright` (and its lock entries). No `.gitignore` entry is Python/Java-only (`spikes/.cache/` holds TS clones too).
- Bench: the click (Python) and mockito (Java) tasks of `bench/tokens.ts`, `bench/latency.ts` and the A/B harness (`bench/ab/{tasks,run,arms,workspace,truth}.ts`, `checks/scripts.ts`, `ref/click-*`, `ref/mockito-*`), the `python` fixture in `bench/client.ts`.
- Spikes: `s6-python.ts`, `s7-java.ts`, `s7-extras.ts`, `s7b-classify.ts`, `s10-py-move.ts`, `lib/java-pick.ts`, `fixtures/java25/`. Their results in `spikes/results/` stay.
- Specs: `openspec/specs/py-provider`, `openspec/specs/java-provider`, and Python/Java requirements or scenarios in `lsp-lifecycle`, `server-status`, `read-tools`, `file-move`, `rename`, `project-tooling`, `benchmark`, `engine-spikes`, `shell-command`.
- Docs: README (status line, the Python and Java install notes, the languages line, the Java exception of rename), `CLAUDE.md` (the `test:frozen` line, the "frozen" wording, the `GROOT_JAVA_HOME` line), `docs/project-context.md` §1 and the status block.

Generic code that exists only because a second language needed it (judged in design, Decision 2):
- `frozen` flag; `ignoredBesideBuildFile` / `BesideRule`; ready signal, import ceiling and the "importing" state; `beforeCall`; `fileRenames` (file rename in a rename edit); `checkFileMove`; `externalSource`; `EngineSetup.requestMs`; `ignoreProgress`; `cleanHover`; the `engineId` argument of `fileScope`; the build-folder rule and `minIntervalMs` of `disk-changes.ts`: removed, dead now.
- `disk-changes.ts` (tsgo uses it for diagnostics), `config-files.ts`, `fileScope`, `validateNewName`, `importLine`, `outlineLabel`, `auxiliaryFile`, `projectKey`, several providers in the registry and in workspace searches: kept, TypeScript or the structure providers use them.

## Capabilities

### New Capabilities

### Modified Capabilities

- `py-provider`: removed.
- `java-provider`: removed.
- `lsp-lifecycle`: no frozen list, no ready-signal strategy, no importing answer, no `beforeCall`.
- `server-status`: no `importing` state.
- `read-tools`: no external-source targets, no Python scenarios.
- `file-move`: no engine refusals of a move, no Python/Java scenarios.
- `rename`: no file renames in an edit, no build-output rule.
- `project-tooling`: no Java CI job.
- `benchmark`: no Java and Python tasks.
- `engine-spikes`: S7 scripts removed.
- `shell-command`: no importing exception in the wording test.

## Impact

- Code: `src/boot.ts`, `src/providers/{py,java}` (deleted), `src/lsp/signal-readiness.ts` (deleted), `src/providers/disk-changes.ts`, `src/providers/types.ts`, `src/core/{registry,ignored,tool-core,notes,status,dependents,workspace-edit}.ts`, `src/lsp/{server-handle,server-readiness,server-supervisor}.ts`, `src/tools/{rename,move-file,common,hover,symbol-brief,diagnostics,workspace-symbol}.ts`, `src/tools/format/*`, `src/shell/grep.ts`.
- Output: no TypeScript, JavaScript or structure answer changes. The `supported:` list already named only TS/JS extensions.
- Dependencies: `basedpyright` leaves the dev dependencies. No new dependency.
