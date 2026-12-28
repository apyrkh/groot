# Spec Delta

## MODIFIED Requirements

### Requirement: Project grouping for dependent projects
For the "open dependent projects" step, the TS provider SHALL group files by their nearest directory with a `package.json`, a `tsconfig.json` or a `jsconfig.json`, and by kind (spec files such as `*.test.*`, `*.spec.*` or files under `test/`, `tests/`, `__tests__/`, against build files). It SHALL skip what "Source in build folders" leaves out. Reason: tsserver finds a file's project by the nearest `tsconfig.json` or `jsconfig.json`, so a folder with its own config is its own project even without a `package.json`.

The provider SHALL mark a file as isolated (see lsp-lifecycle) in two cases. Reason: a file that no config owns is an inferred project of its own, which tsserver sees only while it is open.

1. **Unlinked test config (v0.2.1).** When a package has `tsconfig.json` and a sibling test config (`tsconfig.<x>.json` where a dot- or dash-separated part is `test`, `tests`, `spec`, `specs`, `e2e`, `vitest`, `jest`, `unittest` or `testing`) that `tsconfig.json` does not link through a sibling path in `references` or `extends` (read as JSON with comments), and `tsconfig.json` leaves tests out (an `exclude` entry names tests, it has `files` or `extends` and no `include`, or its `include` misses a `test`, `tests`, `spec`, `e2e` or `__tests__` folder of the package), each test file of that package is isolated.
2. **No config owns the file.** When the root holds at least one `tsconfig.json` or `jsconfig.json`, a file is isolated when no config owns it: not its nearest config, and not a config that it links in `references` (followed further) and whose folder holds the file. An ancestor config does not count: tsserver may put the file in that project (TypeScript 5.6 and later) or in an inferred one, and opening another file of the file's group loads neither, so the file must be opened itself. A config owns a file unless it clearly leaves it out:
   - it has `files` and no `include` and no `extends`, and `files` does not list the file (for example a solution config with `files: []`);
   - it has its own `include` and no entry matches the file (a path, a folder above the file, or a glob with `*`, `**` or `?`; a last part with a wildcard names files only, so `src/*` does not match `src/util/x.ts`);
   - an `exclude` entry matches the file;
   - the file is JavaScript (`.js`, `.jsx`, `.mjs`, `.cjs`), the config is a `tsconfig.json` with no `extends`, and `compilerOptions` sets neither `allowJs` nor `checkJs`.

   A config that cannot be read, an `extends` with no local `include`, or an entry that cannot be parsed counts as owning the file (today's behavior), so a wrong guess never isolates a whole package. A file with no config above it is isolated. When the root holds no `tsconfig.json` or `jsconfig.json` at all, every file is isolated by this rule: both engines (tsgo and typescript-language-server) then build one inferred project from the open files and what they import, so a file that uses the name is seen only once it is open.

The rules read only config files of folders found by the tree scan (`tsconfig.json`, `jsconfig.json` and their test configs and linked configs), once per step. On macOS and Windows, config paths match without case, as tsserver does there.

#### Scenario: Spec and build in one package
- **WHEN** a package has `src/a.ts` and `src/a.test.ts` that both use the identifier
- **THEN** they are two groups, and one file of each is opened

#### Scenario: Root folder with its own tsconfig
- **WHEN** the root has `package.json` and `tsconfig.json`, and `e2e/` has its own `tsconfig.json` and no `package.json`
- **THEN** `e2e/` files and other root files are in different groups, and one file of each group that uses the name is opened

#### Scenario: Script that no config owns
- **WHEN** the root `tsconfig.json` has `files: []` and `references` to packages only, and `scripts/check.mjs` imports and calls the symbol
- **THEN** `lsp_references` lists `scripts/check.mjs`, or names it as `not searched` when the cap cuts it

#### Scenario: Unknown include
- **WHEN** a package `tsconfig.json` has `extends` and no local `include`
- **THEN** its files are not isolated by rule 2, and the package is still one group

#### Scenario: Plain JavaScript with no config
- **WHEN** the root has a `package.json` and `.js`, `.mjs` and `.jsx` files and no `tsconfig.json` or `jsconfig.json`, and three files import `joinPath` from `src/path.js`
- **THEN** `lsp_references` from the declaration lists all three files and `lsp_rename` edits all of them, on tsgo and on ts-ls
