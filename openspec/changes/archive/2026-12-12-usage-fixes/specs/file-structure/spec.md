## MODIFIED Requirements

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
