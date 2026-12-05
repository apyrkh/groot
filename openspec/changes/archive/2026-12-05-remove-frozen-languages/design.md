## Context

D9 froze Python and Java; `honest-answers` hid them from the "no provider" list with a `frozen` flag. On 2026-12-05 the owner decided to remove them: groot targets full-stack web on the JS/TS stack (D10, Part B). The code stays in git history and in the tag `v0.7.0`. Another change, `extra-servers`, is built in parallel and touches `src/providers/types.ts`, the registry, `def`/`hover` and `groot status`.

## Goals / Non-Goals

**Goals:**
- Delete everything that exists only for Python or Java: providers, wiring, env vars, tests, fixtures, goldens, CI job, script, dev dependency, runnable bench tasks and spikes.
- Delete generic hooks that only Python or Java used and that nothing else uses now.
- Keep the generic proofs (a no-provider message, several providers in the registry, the rule "language details only in a provider or an engine") with a fake provider or the structure providers.
- Make specs, current docs, `CLAUDE.md` and README true.

**Non-Goals:**
- No refactor of the provider seam: `LanguageProvider`, `Engine`, `StructureProvider` and the registry stay, with several providers allowed.
- No behaviour change for TypeScript, JavaScript or the structure languages. No TS golden changes.
- No README rewrite (a separate change follows), no rewrite of history sections of `docs/project-context.md`.

## Decisions

### 1. Delete, do not hide

The `frozen` flag and the registry filter go with the providers. The supported list is every provider's extensions, today only the TS/JS ones, so its text does not change.

### 2. Generic hooks: remove the dead ones, keep the used ones

Each hook was checked with `rg` over `src` (who sets it, who reads it).

Removed (only `py` or `java` set it):
- `frozen`.
- `ignoredBesideBuildFile` and `BesideRule` (build output folders next to a build file). `ignoredSegment` keeps its plain folder list.
- `EngineSetup.readySignal`, `ReadinessConfig.importCeilingMs` and the whole "importing" state: `ImportingError`, the stuck-import note, the importing refusal of `rename`/`mv`, the `importing` server state in `groot status`, the importing slots of `check` and of workspace searches.
- `EngineSetup.beforeCall` (and its untracked-files note): Java's stand-in for a file watcher. `src/providers/disk-changes.ts` stays (tsgo diagnostics use it), without its Java-only build-folder rule and `minIntervalMs`.
- `EngineSetup.fileRenames`: a file rename inside a rename edit (a Java class rename). Rename edits with a resource operation are refused again, as for every other resource operation. `moveTo` in `write-files` stays: `mv` uses it.
- `EngineSetup.checkFileMove`: engine refusals of a move.
- `EngineSetup.externalSource`: definition targets that are not `file:` URIs.
- `EngineSetup.requestMs`: a per-engine request timeout. The handle's own timeout setting stays.
- `EngineSetup.ignoreProgress` and `EngineSetup.cleanHover`.
- The `engineId` argument of `fileScope` (only the Python provider read it).

Kept (TypeScript or the structure providers use them): `disk-changes.ts`, `config-files.ts` (with its `wildcardLeafIsFile` option and the folder default, a generic glob rule), `fileScope`, `auxiliaryFile`, `validateNewName`, `importLine`, `outlineLabel`, `projectKey`, `pullDiagnostics`, `checkStart`, `onNotification`, `diagnosticsEngines`, several providers in the registry and in workspace searches, the split of a wide rename edit (a guard on any server's answer), `documentChanges` before `changes` (the LSP rule).

The planned extra servers (S19) need "ready after `initialize`", a deadline with a kill and capability checks. None of the removed hooks gives these, so `extra-servers` loses nothing.

### 3. Generic proofs

Tests that used Python or Java only as "a second language" keep their point with a fake provider (as `test/fake-lsp/provider.ts` already does) or with the structure providers. Tests that test only a removed hook go with it.

### 4. Bench and spikes

Runnable tasks that need a Python or Java server would now fail (groot answers "no provider"), so they go: the click and mockito tasks of `bench/tokens.ts`, `bench/latency.ts` and the A/B harness, and the Python/Java-only spikes. Written results (`bench/results/*.json`, `spikes/results/*.json`) and write-ups stay as history. Mixed spikes (S8, S12, S13, S18) stay as they are: they are throwaway scripts that talk to servers directly and do not use groot's providers. `bench/usage-scan.ts` stays unchanged: its `java` and `pyright` words classify shell commands in session logs, not groot languages.

## Decisions without the user

- The importing state is removed with the ready signal, though it is the largest piece: nothing can reach it without a ready signal, and S19 found that extra servers need another readiness rule ("ready after `initialize`").
- A rename edit with a file rename is refused, as every other resource operation; no TS server sends one.
- The `didChangeWatchedFiles` notice after a rename write stays (it was added for jdtls, but it is what a client file watcher does, and removing it would change TS behaviour).
- Formatter goldens with Java sample data (`fmt-definition-body-library`, `fmt-status-stopped-budget`) get neutral sample data; their shape does not change. No TS answer golden changes.
- Spec requirements that lose a scenario are REMOVED and ADDED again under a new name (`Readiness strategies`, `Server limits`, `One line per running server`, `Readiness level of a tool`): `openspec validate --strict` refuses a MODIFIED block that drops a scenario.
- The mixed spikes S8, S12, S13 and S18 keep their Python/Java branches: they are history scripts outside `tsconfig`, and cutting them is a rewrite.
- `bench/ab/ref/click-*` and `mockito-*` go with their tasks: they are inputs of checks, not results. The results JSON keeps the task ids.
- `bench/usage-scan.ts` keeps `java` in its list of shell tools and `pyright` among type checkers: it reads the owner's sessions in any language.

## Risks / Trade-offs

- [Merge conflict with `extra-servers` in `types.ts`, the registry, `hover`] → edits there are pure deletions.
- [A user of 0.7 on Python or Java] → the release note says so; `v0.7.0` stays on npm.
