## 1. Reproduce

- [x] 1.1 Fixture `plain-js-bare` (ESM `.js`, `.mjs`, `.jsx`, CommonJS `.cjs`, no config) and real-engine tests on tsgo and ts-ls for references, rename, CommonJS and name-only lookup; verify all 10 fail on the old code

## 2. Fix

- [x] 2.1 TS provider: every file isolated when the root has no `tsconfig.json` or `jsconfig.json`; update the owners unit test
- [x] 2.2 Dependents step: open-file limit instead of the 12-file cap when every file is isolated; fake-server tests for under and over the limit
- [x] 2.3 Workspace warm-up: open files that hold the query when every file is isolated, with the count note; fake-server tests, and a test that a root with a project group opens only the warm-up file

## 3. Verify and record

- [x] 3.1 `bun run verify` green, no golden changed
- [x] 3.2 Timing on a generated 5,000-file config-less root (tsgo and ts-ls)
- [x] 3.3 Record the result in `docs/project-context.md` (D9 item 3)
