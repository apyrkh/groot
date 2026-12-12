# file-structure Specification

## Purpose
Gives CSS, HTML and JSON files a structure (outline, the enclosing place of a line, grep context) from groot's own parser, with no language server, so the files around TS/TSX code are a map too.

## Requirements

### Requirement: Structure-only languages
groot SHALL read the structure of CSS (`.css`), HTML (`.html`, `.htm`) and JSON (`.json`, `.jsonc`) files with a bundled parser and SHALL start no language server for them. A JSON file with comments or trailing commas (`tsconfig.json`) SHALL be read; the keys around a syntax error SHALL still be listed (with the note of "A note for parse errors"). A file that a language provider claims SHALL stay with that provider. The parser and the grammars SHALL load only when a call asks for the structure of such a file: a call on TS/JS files only SHALL NOT load them.

#### Scenario: A tsconfig with comments
- **WHEN** `groot outline tsconfig.json` runs on a file with `//` comments and a trailing comma
- **THEN** its keys are listed and no error is printed

### Requirement: A note for parse errors
When the parse of a structure-only file has an error that can change the outline, `outline` SHALL end with one line `(parse errors near line <N>: the structure may be incomplete)`, where `N` is the line of the first such error (the parser's recovery point, so it may be after the cause). `at` SHALL print the same line after its answer (or after its top-level error) when the asked line is at or after `N`. Errors that lose no entry SHALL give no note: a trailing comma in JSON; in CSS an error inside an at-rule prelude (Tailwind's `@import "x" source(…)`; at-rules are named from the source), inside a declaration (`--*: initial`) or inside a keyframe step (`16.4%`). A missing `}` SHALL always count.

#### Scenario: A JSON key without a colon
- **WHEN** `groot outline broken.json` runs on an object whose line 3 is `"x" 1,`
- **THEN** the keys the parser recovered are listed and the last line is `(parse errors near line 3: the structure may be incomplete)`; `groot at broken.json:4` ends with the same line, `groot at broken.json:2` does not

#### Scenario: Tailwind and JSONC
- **WHEN** a CSS file has `@import "tailwindcss" source("../src");`, `--*: initial;` and a `16.4%` keyframe step, or a `tsconfig.json` has a trailing comma
- **THEN** its outline has no parse note

#### Scenario: TS call pays nothing
- **WHEN** `groot outline src/a.ts` runs
- **THEN** the parser of the structure-only languages is not loaded

### Requirement: Other commands on a structure-only file
`def`, `refs`, `impl`, `hover`, `brief`, `rename`, `mv` and `check` on a structure-only file SHALL fail with the one-line reason `not available for .<ext> files: groot reads only their structure (outline, at, grep)`, in the form each command uses for a file error. The `(supported: …)` list of `no provider` SHALL NOT name the structure-only extensions.

#### Scenario: Check of a CSS file
- **WHEN** `groot check src/app.css` runs
- **THEN** stderr is `groot: src/app.css — not available for .css files: groot reads only their structure (outline, at, grep)` and the exit code is 1

### Requirement: CSS outline
The outline of a CSS file SHALL list, in source order with the usual output shape (`outline` spec), one line per:
- rule: its selector list, whitespace collapsed (`.btn, .btn:hover`);
- at-rule: its text up to its block or its end, whitespace collapsed, without the `;` (`@media (min-width: 640px)`, `@layer base`, `@theme`, `@utility tab-4`, `@import "tailwindcss"`, `@keyframes spin`); an at-rule with a block is a parent of what its block holds; an at-rule without a block inside a block (`@apply`) SHALL NOT be listed;
- custom property: its name as written (`--color-brand`, `--color-*`), under its rule or at-rule. When one rule or at-rule holds more than 10 custom properties, the outline SHALL show one line for them instead, `<a>-<b>  <n> custom properties` at the first of them (the range is the usual range of an entry, `outline` spec), with the properties under it (a larger `--depth` lists them). `at` and `grep` SHALL still name the property and its rule or at-rule.
An at-rule whose prelude the grammar does not parse (any at-rule but `@import`, `@media`, `@charset`, `@namespace`, `@supports`, `@scope` and `@keyframes`; for example Tailwind's `@plugin "x";`, `@source inline("{a,b}");`, `@custom-variant dark (…);`) SHALL be named by its source text up to its block or `;`, and a broken prelude SHALL NOT hide the rules after it.
Other declarations and keyframe steps SHALL NOT be listed. A name longer than 80 characters SHALL be cut with `…`. A line has no label word: the name is the whole entry. Nested rules SHALL be children of their rule.

#### Scenario: Tailwind 4 file
- **WHEN** a file has `@import "tailwindcss";`, `@theme { --color-brand: #0a7; }`, `@layer components { .btn { … } }` and `@utility tab-4 { … }`
- **THEN** the outline lists `@import "tailwindcss"`, `@theme` with `--color-brand` under it, `@layer components` with `.btn` under it, and `@utility tab-4`

#### Scenario: Tailwind 4 directives the grammar does not know
- **WHEN** a file has `@plugin "@tailwindcss/typography";`, `@source inline("{hover:,}bg-red-{50,950}");` and `@custom-variant dark (&:where(.dark, .dark *));`, then a rule `.after`
- **THEN** the outline lists `@plugin "@tailwindcss/typography"`, `@source inline("{hover:,}bg-red-{50,950}")`, `@custom-variant dark (&:where(.dark, .dark *))` and `.after`

#### Scenario: Broken rule
- **WHEN** a rule misses its closing brace in the middle of the file
- **THEN** the outline still lists the rules the parser recovered, and the call does not fail

#### Scenario: A big theme
- **WHEN** `@theme { … }` holds 98 custom properties on lines 4-101
- **THEN** the default outline shows `@theme` with one line `4-101  98 custom properties` under it, `--depth 3` lists the 98 under that line, and `groot at` on line 50 names the property `in @theme`

### Requirement: HTML outline
The outline of an HTML file SHALL list the elements that have an `id`, and the elements `header`, `nav`, `main`, `section`, `article`, `aside`, `footer`, `form`, `dialog`, `template`, `script` and `style`, as `tag#id.class.class.class` (at most 3 classes, then `…`). Other elements SHALL NOT be listed; the listed elements inside them SHALL be children of the nearest listed element around them.

#### Scenario: A page
- **WHEN** a page has `<main id="app" class="flex">` holding a `<section class="hero">` and a `<div>` with no id
- **THEN** the outline lists `main#app.flex` with `section.hero` under it, and no `div`

### Requirement: JSON outline
The outline of a JSON file SHALL list one line per key, named by the key as written without quotes, its keys nested under it. An object inside an array SHALL be listed as `[<index>]` with its keys under it (inside nested arrays, by all its indexes: `[1][0]`); scalar array items SHALL NOT be listed; an array at the top level SHALL be read as well. The usual depth and line caps of `outline` apply.

#### Scenario: package.json
- **WHEN** a `package.json` has `name`, `scripts` with `build` and `test`, and `dependencies`
- **THEN** with the default depth the outline lists `name`, `scripts` with `build` and `test` under it, and `dependencies` with its packages under it

#### Scenario: A lock file
- **WHEN** a 20,000-line `package-lock.json` is outlined
- **THEN** the output is at most 300 entry lines with the usual cut line, in under one second

### Requirement: Enclosing place in structure-only files
`groot at <file>:<line>` and `groot grep` SHALL use the structure of these files as they use the symbols of a TS file (shell-command "Symbol around a line" and "Text search"), with these places: the smallest CSS rule, at-rule or custom property that holds the line, with the next one around it; the smallest listed HTML element, with the next one around it; the smallest JSON key that holds the line, named by its whole key path (`compilerOptions.paths["@/*"]`, `packages["node_modules/react"].version`, `items[2].name`), with no parent part. A name that is not a plain identifier SHALL be written as `["<key>"]`. The header has no label word: `<file>:<line> → <name> (lines <a>-<b>)[ in <name> (lines <c>-<d>)]`. `at` has a line only: when several entries share it, the answer SHALL be the smallest entry that holds the whole line. A `grep` hit has a column: it SHALL go to the smallest entry that holds the match (`.a { … } .b { color: blue }`: a hit on `blue` is under `.b`).

#### Scenario: A line inside a media query
- **WHEN** `groot at src/app.css:14` runs and line 14 is a declaration of `.btn` inside `@media (min-width: 640px)`
- **THEN** the header is `src/app.css:14 → .btn (lines 13-15) in @media (min-width: 640px) (lines 12-16)`, followed by the rule's source

#### Scenario: A JSON value
- **WHEN** `groot at tsconfig.json:6` runs and line 6 is `"@/*": ["./src/*"]` inside `paths` inside `compilerOptions`
- **THEN** the header is `tsconfig.json:6 → compilerOptions.paths["@/*"] (lines 6-6)`

#### Scenario: A class on both sides
- **WHEN** `groot grep btn-primary` runs and the class is in a TSX component and in a CSS rule
- **THEN** the TSX hit is under its component function and the CSS hit under `.btn-primary (lines <a>-<b>)`

### Requirement: Guards for huge and minified files
A structure-only file over 2 MB, or with a line over 50000 characters (minified or bundled: the rule `grep` and `at` use for TS/JS files), SHALL get no structure. `outline` SHALL fail with one line: `<file> is over 2 MB (<size> MB): no structure for it; find the place with groot grep, or read it in parts` or `<file> has a line over 50000 characters (minified or bundled): no structure for it; find the line with groot grep, or read it`. `at` SHALL answer as it does for a TS/JS file with such a line, or with the size line. `grep` SHALL show the hits without symbols, with its note for long lines or for files without symbols.

#### Scenario: Minified CSS
- **WHEN** `groot outline dist/app.min.css` runs on a file of one 60,000-character line
- **THEN** the answer is one error line that names a line over 50000 characters and the exit code is 1

### Requirement: Status of structure-only languages
`groot status` SHALL list each structure-only language after the language servers: a line `<Language> (structure only: outline, at, grep)` and one line `  <grammar>  parser · <version> · bundled · <path>` for its grammar file, or `  <grammar>  not found · checked <path>` when the file is missing from the package.

#### Scenario: Installed package
- **WHEN** `groot status` runs from an installed package
- **THEN** the output has `CSS (structure only: outline, at, grep)` and `  tree-sitter-css  parser · 0.25.0 · bundled · <path>`, and the same for HTML and JSON

### Requirement: HTML files still count as not checked
A file that only a structure-only language reads SHALL still count for the `also N text mentions in M files, not checked` note of `refs`, `brief`, `rename` and `mv` (ts-provider: `.html` is a file that can use TS code that no server reads).

#### Scenario: Name in an HTML page
- **WHEN** `groot refs formatTitle` runs and an `.html` file names `formatTitle` once
- **THEN** the answer has the note `(also 1 text mention in 1 .html file, not checked)`
