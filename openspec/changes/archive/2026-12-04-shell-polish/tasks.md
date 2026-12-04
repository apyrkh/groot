## 1. Tests that fail on the old code

- [x] 1.1 Stub-core tests (cut answer, `--offset 0`, identifier characters), real-server tests (130 declarations, 30 and 205 mentions, subfolder errors), format tests

## 2. Fix

- [x] 2.1 Exact names and the cut flag in the tool data; the shell uses them; the cut header
- [x] 2.2 File-only fallback bound and its error
- [x] 2.3 `--offset 0`
- [x] 2.4 Error paths from the working directory
- [x] 2.5 `identifierChars` in the provider
- [x] 2.6 Both warm-up notes, shorter wording

## 3. Verify

- [x] 3.1 `bun run verify` green
