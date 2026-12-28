# Spec Delta

## MODIFIED Requirements

### Requirement: Text search
`groot grep <pattern> [path …]` SHALL search the text of files inside groot, with no external search tool.
- **Pattern:** a JavaScript regular expression with the `u` flag, matched per line (`^` and `$` hold per line; no match spans lines). Lines end at `\r\n`, `\r` or `\n`, as the language server counts them; a final line break starts no empty line, and a BOM is not part of line 1 (as ripgrep). The search SHALL run where it can be stopped and SHALL stop after 10 s of search time (reads do not count) with the error `the search for "<pattern>" was stopped after 10 s: …` that names backtracking and `-F`, exit 1; it SHALL never hang. `-F` SHALL take the pattern as a literal string, `-i` SHALL ignore case, `-w` SHALL keep only matches with no letter, digit or `_` right before or after. An invalid pattern (including ripgrep-only syntax such as `(?i)`, `\A`, `\z`) SHALL be one error line `invalid pattern "<pattern>": <reason>; groot grep takes a JavaScript regex (…)`, exit 1.
- **Files:** the files of the tree scan (in a git work tree: tracked and untracked files that git does not ignore; without the provider's ignored folders), TS/JS and all others, inside the scope. The scope SHALL be the working directory, or the given paths: a folder keeps the scanned files under it; a file is searched even when the scan leaves it out. A missing path SHALL be `file not found: <path>`; a folder with no scanned file under it SHALL be an error, not "no hits", and so SHALL a folder outside the workspace. In a git work tree, kept files in a build folder that are no source (ts-provider) SHALL be searched only when a path argument is that folder or inside it; otherwise their hits SHALL be left out with one line `+<n> hits in <m> files under <folders> left out (a folder groot skips): add it as a path`. Files over 8 MB SHALL NOT be read, and binary files (a NUL byte) SHALL NOT be shown; a note SHALL give the count of each and name up to 3 of them. When the walk limit cut the listing, a note SHALL say so.
- **Tests:** files that the provider names test files SHALL be left out unless `--tests`, or named as an argument. When hits were left out, one line SHALL say `+<n> hits in <m> test files left out: add --tests`.
- **Hits:** a hit is a line with a match. The answer SHALL start with `<n> hits in <m> files`, with ` (showing a-b)` when the page is not all of them, or be `no hits`. Files SHALL be in this order: the files of the code provider (TS/JS), then the others after one line `-- other files --` (neutral: some of them have symbols too); inside each part, files outside tests first, then by path. Paths SHALL be relative to the working directory.
- **Structure:** in a TS/JS file, and in a structure-only file (file-structure: CSS, HTML, JSON), hits SHALL be grouped under the smallest symbol that holds the line (in a structure-only file, the smallest entry that holds the match, when several entries share the line), by the rule of "Symbol around a line" on the server's document symbols (on groot's own parse for a structure-only file), with a header `  <kind> <name> (lines <a>-<b>)` (`  <name> (lines <a>-<b>)` for a structure-only file) and ` in <kind> <name> (lines <c>-<d>)` for the next symbol around it, so each header gives the ranges to read; hits outside every symbol SHALL be under `  top level`, and so SHALL hits, in a TS/JS file, in a symbol of one line that has no symbol around it (a one-line top-level statement), so its text is printed once, as the hit line; next groups with the same header are one group. Groups SHALL be in the order of their first hit. A hit line SHALL be `    <line>: <text>`. Hits of other files, and of files without symbols, SHALL be `  <line>: <text>`. A hit SHALL never be shown under a symbol that the server (or groot's parse) did not give.
- **Text:** the source line, trimmed, cut at 100 characters with `…`; when the first match ends past that, the cut SHALL start up to 30 characters before the match, with a leading `…`.
- **Size:** at most `--limit` hits (default 50) from `--offset` (default 0), in display order. When hits are left, the line `+<n> more hits in <m> files → --offset <k>, or narrow with a path` SHALL follow. An offset past the end SHALL say so (exit 0).
- **Bound:** symbols SHALL be asked for at most 100 TS/JS files per call (the one-shot budget of files one step opens), in display order; hits in further files SHALL be shown without symbols, with the note `(symbols for the first 100 TS/JS files only: hits in <n> more files are shown without them)`. Structure-only files SHALL NOT count toward this bound. A file whose symbols groot could not get (the server gave none, or a structure-only file over 2 MB) SHALL be shown without them, with the note `(no symbols for <n> files; their hits are shown without them)`.
- **Long lines:** a TS/JS file or a structure-only file with a line over 50000 characters (minified or bundled) SHALL NOT be sent to the language server or parsed: its hits SHALL be shown without symbols, with the note `(no symbols for <n> files with a line over 50000 characters (minified or bundled): <paths>; their hits are shown without them)`. Such a file SHALL NOT count against the bound above.
- **`--files`:** one line per file, `<path> (<hits>)`, paged by file with `--limit` and `--offset`, with the same header, separator and notes; it SHALL start no language server.
- **Exit:** 0 with an answer, hits or `no hits`; 1 on an error (stdout empty, one stderr line).

#### Scenario: One hit in a one-line function
- **WHEN** `groot grep -F 'p.replace(/' src` runs and the match is on line 11, in the arrow function `clean` inside method `add`
- **THEN** stdout is `1 hit in 1 file`, `src/store.ts`, `  function clean (lines 11-11) in method add (lines 9-13)`, `    11: const clean = …`, and the exit code is 0

#### Scenario: Many hits in one symbol
- **WHEN** `groot grep full src/store.ts` runs and lines 10 and 12 match, both in method `add`
- **THEN** one header `  method add (lines 9-13) in class Store` is printed with both hit lines under it

#### Scenario: Top-level hits
- **WHEN** a file imports the searched name on line 1
- **THEN** that hit is under `  top level`, not under the next symbol

#### Scenario: One-line top-level statement
- **WHEN** `groot grep LIMIT` runs and the only hit is `export const LIMIT = 42;` on line 19
- **THEN** stdout is `1 hit in 1 file`, `a.ts`, `  top level`, `    19: export const LIMIT = 42;`; there is no `const LIMIT (lines 19-19)` header

#### Scenario: Import and one-line constant
- **WHEN** a file has hits on line 1 (an import) and line 3 (a one-line `const`), with no symbol between them
- **THEN** both hits are under one `  top level` header

#### Scenario: A non-code file
- **WHEN** the pattern matches a Markdown file and TS files
- **THEN** the Markdown file comes after `-- other files --`, its hits as `  <line>: <text>`

#### Scenario: Limit
- **WHEN** `groot grep mergePath --limit 2` runs and there are 10 hits
- **THEN** the header says `(showing 1-2)`, the last hit line is followed by `+8 more hits in 5 files → --offset 2, or narrow with a path`, and `--offset 2` shows hits 3-4

#### Scenario: Tests left out
- **WHEN** a test file holds 2 hits and `--tests` is not given
- **THEN** it is not shown, and the line `+2 hits in 1 test file left out: add --tests` is printed

#### Scenario: Files mode
- **WHEN** `groot grep mergePath --files` runs
- **THEN** each file is one line `<path> (<hits>)`, and no outline is asked

#### Scenario: Word and case
- **WHEN** `groot grep -w path src/store.ts` runs
- **THEN** `paths` does not match, `path` and `./router/path` do; and `-i STORE` matches `Store`

#### Scenario: No hits
- **WHEN** nothing matches
- **THEN** stdout is `no hits`, stderr is empty, and the exit code is 0

#### Scenario: A pattern that backtracks without end
- **WHEN** the search runs past its 10 s bound (`(a+)+$` on a long line of `a`)
- **THEN** it is stopped, stderr is one line that starts `the search for "(a+)+$" was stopped after 10 s`, stdout is empty, and the exit code is 1

#### Scenario: Lines as ripgrep counts them
- **WHEN** `^$` or `a*` is searched in files that end with a line break, or `^x` in a file with a BOM
- **THEN** no hit is reported past the last line, and the first line matches `^x`

#### Scenario: A folder groot skips
- **WHEN** git keeps `build/release.ts` with a hit, no project config includes it, and the search has no path
- **THEN** the hit is not shown and the line `+1 hit in 1 file under build left out (a folder groot skips): add it as a path` is printed; `groot grep <pattern> build` shows it

#### Scenario: Invalid pattern
- **WHEN** `groot grep 'p.replace(/'` runs
- **THEN** stderr is one line that starts `invalid pattern "p.replace(/": ` and names the JavaScript flavor, stdout is empty, and the exit code is 1

#### Scenario: Structure bound
- **WHEN** a page holds hits in 103 TS files
- **THEN** 100 files are outlined, the other 3 are shown without symbols, and the note says so

#### Scenario: A CSS file
- **WHEN** the pattern matches a TS file and a rule in `src/app.css`
- **THEN** the CSS file comes after `-- other files --`, its hit under `  .btn (lines <a>-<b>)`
