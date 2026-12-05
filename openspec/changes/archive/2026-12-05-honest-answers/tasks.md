## 1. Text mentions in files no server reads

- [x] 1.1 `LanguageProvider.textOnlyExtensions`; the TS list; `scanTree` option `extensions` and `extra`; a unit test of the scan (claimed files never extra, ignored folders skipped)
- [x] 1.2 The counting function and the note wording in core; `MentionsResult.unread` from `findMentions`; `unreadMentions` on the tool context; unit tests of the count and the wording
- [x] 1.3 The note in `refs`, `brief`, `rename`, `mv`; golden or tool tests with `.astro`/`.vue` files that fail on the old code

## 2. impl without nameless object literals

- [x] 2.1 `LanguageProvider.namelessImplementation` and the TS rule; unit tests for every form of the probe
- [x] 2.2 `impl` drops them before paging, with the note; a real-server test on tsgo and on ts-ls (classes, typed const, `satisfies` const kept; `return {` and a default parameter left out)

## 3. grep on a skipped folder

- [x] 3.1 A folder argument with no scanned file is walked on its own; shell test with a folder under `node_modules` and a gitignored folder; the error stays for an empty folder

## 4. No provider message

- [x] 4.1 `LanguageProvider.frozen` on Python and Java; the registry lists the others; tests updated

## 5. Verify

- [x] 5.1 Goldens updated; `bun run verify` green; `openspec validate honest-answers --strict` passes; no leftover language-server processes
