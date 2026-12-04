## Context

tsgo answers `workspace/symbol` from the projects it has loaded. It loads the project of each open file and, when a root `tsconfig.json` references packages, those packages too. It has no request that lists the loaded projects. groot opened one file for tsgo, so in a monorepo whose packages have their own `tsconfig.json` and no root config references them, only one package was searched, and nothing said so.

Reproduced on generated monorepos (`packages/pkg-NN`, each with `package.json` and `tsconfig.json`, no root config), on 0.7.0:

- Shape (a), two independent `makeWidget` declarations in `pkg-00` and `pkg-09`: `groot symbols` listed only `pkg-00`; `groot rename makeWidget makeGadget` renamed in `pkg-00` and listed `pkg-09` as a text mention (exit 0); `lsp_workspace_symbol` the same on 0.6.0.
- Shape (b), one declaration in `pkg-00` imported by `pkg-09` through a relative path, a workspace link (`node_modules/@m/pkg-00`) or a `paths` alias: the name lookup found the one declaration, and rename (shell, `lsp_rename`) and references edited or listed the importer. Same on 0.6.0. With more than 12 importing packages, a rename from a file and line is refused with the `not searched` list (nothing written).
- With a root `tsconfig.json` that references every package, or one with no `files`/`include` (it then holds every file), tsgo found both declarations with one open file, also with 40 packages.

## Decisions without the user

- **Load the projects that hold the query, not every project.** A declaration of a name holds the name as text, so a project with no file that holds the query (any case) cannot hold an exact match. Loading only those keeps the cost to what is needed and makes the exact-name list complete or marked cut without guessing what tsgo loaded on its own. Matches of other names (a server may match `mW` to `makeWidget`) in projects that stay unloaded may be missed; that is how tsgo answered before, and the shell uses only exact names.
- **Open the file that holds the query.** It loads its project like any other file, and it is the file that matters when a config leaves it out.
- **Same bounds as `workspaceSymbolPerProject`:** 16 projects per call, never past the open-file limit, the same notes, and the scan limit marks the search cut. ts-ls and vtsls keep the per-project warm-up (no golden moves).
- **A new engine flag instead of flagging tsgo `workspaceSymbolPerProject`.** That flag also means "each project's answer is cut at the cap on its own" (`exactCut` logic) and opens a file in every project: on a repo whose root config already loads every package it would add a false `(searched 16 of 20 projects)` note, and the shell would then list and not run on every name.
- **Bench task 29 (`getParserServices` refs, 151 → 147):** not a regression. `lsp_references` with `includeDeclaration: false` drops what `textDocument/definition` returns for the position (read-tools spec). tsgo's definition names all five declarations (four overload signatures and the implementation); ts-ls named only the implementation, so it listed the other four as references. With `includeDeclaration: true` both engines give 152. The stored result was from the last full bench run (2026-12-02, ts-ls default); tsgo became the default in v0.6 (`tsgo-default`). The file is added as `not-a-ref` (declarations) to the completeness notes.

## Risks / Trade-offs

- [Cost] The warm-up reads the source files of unloaded projects for each name search on tsgo (until one hit per project) and opens up to 16 files. typescript-eslint, `groot symbols getParserServices`: 0.76 s → 2.7 s; hono: about +0.1-0.2 s. The answers got more complete there too (tsgo had not loaded test-config projects): `groot symbols compose` on typescript-eslint found 27 matches instead of 21.
- [Importers count as holders] A package that only imports the name also holds it, so more than 16 such packages make the first search cut (the shell lists, and `groot <cmd> <name> <file>:<line>` works). A repeat MCP call loads the rest.
- [Shell and the 12-file dependents cap] A shell rename from a file and line with more than 12 importing packages is refused and says "repeat the call", which a one-shot shell process cannot do. Safe (nothing written), but not fixed here.
