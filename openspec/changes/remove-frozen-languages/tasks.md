## 1. Providers and wiring

- [x] 1.1 Delete `src/providers/py` and `src/providers/java`; remove them and their env vars from `src/boot.ts` (`disk-changes.ts` stays: tsgo uses it)
- [x] 1.2 Remove the `frozen` flag and the registry filter; the supported list is every provider's extensions

## 2. Dead generic hooks

- [x] 2.1 Remove `ignoredBesideBuildFile` / `BesideRule` (keep `ignoredSegment` with its folder list)
- [x] 2.2 Remove the ready signal, the import ceiling and the importing state (notes, refusals, status state, `check` and workspace slots)
- [x] 2.3 Remove `beforeCall` and the untracked-files note
- [x] 2.4 Remove `fileRenames` (file renames inside a rename edit)
- [x] 2.5 Remove `checkFileMove`, `externalSource`, `EngineSetup.requestMs`, `ignoreProgress` and `cleanHover`

## 3. Tests

- [x] 3.1 Delete the Python/Java-only tests, goldens and fixtures; drop the frozen ignore patterns and `test:frozen` from `package.json`
- [x] 3.2 Rewrite mixed tests: keep generic proofs with a fake provider or the structure providers; delete the tests of removed hooks
- [x] 3.3 Confirm no TS golden changed

## 4. Tooling, bench, spikes

- [x] 4.1 Delete `.github/workflows/frozen.yml`; remove `basedpyright` from the dev dependencies and the lock file
- [x] 4.2 Remove the click and mockito tasks from `bench/tokens.ts`, `bench/latency.ts`, `bench/client.ts` and the A/B harness (with their refs and tests); keep results
- [x] 4.3 Delete the Python/Java-only spikes (`s6-python`, `s7-java`, `s7-extras`, `s7b-classify`, `s10-py-move`, `lib/java-pick`, `fixtures/java25`) and trim `spikes/README.md`
- [x] 4.4 Check `bench/usage-scan.ts` still runs (`bun test test/bench/usage-scan.test.ts`)

## 5. Docs and specs

- [x] 5.1 Delta specs: retire `py-provider` and `java-provider` (`retire_capabilities: true`); remove or rewrite the Python/Java and dead-hook requirements in the other specs
- [x] 5.2 `docs/project-context.md`: status block, §1, D10 item (new item before `dogfood-rescan`, renumbered), history notes only where a reader would be misled
- [x] 5.3 `CLAUDE.md`: remove the `test:frozen` line, the Java line and "frozen" wording; README: remove what became false
- [x] 5.4 Instructions text (`src/guide.ts`): regenerate the instruction files and the `CLAUDE.md` block if it changed

## 6. Check

- [x] 6.1 `rg -i "pyright|jdtls|python|\bjava\b"` over `src`, `test`, `.github`, `package.json`, `README.md`, `CLAUDE.md`, `skills`, `openspec/specs` is empty or every hit is justified in the report
- [x] 6.2 `openspec validate remove-frozen-languages --strict` and `bun run verify` pass
