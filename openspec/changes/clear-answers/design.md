# Design

The owner asked for this spec on 2026-12-28 and wants the build later. **The build needs the owner's go.** The choices below are proposals.

## Decisions

- **Uses of another symbol: ask the server, do not guess.** For each place of the old name that the rename does not edit, groot asks for its definition, on the text before the write. Only when the server gives a definition, and none of them is the renamed symbol, the place is a use of another symbol. No answer, an error, a place in a comment or a string, or an untyped value: it stays a text mention. So a missed place is never hidden.
- **A limit for these requests:** at most 200 places. The rest stay text mentions. Measure the time on a large repo; a rename must not get more than 10% slower.
- **The declaration of the other symbol counts too** (`interface Task { state }`): its definition is itself.
- **Names in strings of tests: strings only, not comments.** The scan reads strings and templates with the scanner that the provider has (`src/providers/ts/scan.ts`). Titles of tests are left out: `test("load works")` says nothing about a use. The line says "in a string", not "a use": groot does not know if the string is code.
- **Main code first, with no list of folder names.** "Script" is not something groot can know. A file that a project config owns comes before a file that no config owns; the owner data is there already. A script that a config includes stays next to the main code. If the build shows that this helps too rarely, say so instead of adding names such as `scripts/`.
- **groot still never chooses.** The list has the same matches and the same exit code.
- **The import bug:** `tsImportLine` in `src/providers/ts/outline.ts` treats the whole line as an import. The check must look at the place of the name: inside the import statement or after its end.

## Risks

- Agents may read a shorter mentions list as "all clear". So the count line names the other symbols, and an unproven place stays in the list.
