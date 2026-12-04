## Context

Reproduced on 0.7.0 with generated monorepos (`packages/pkg-NN`, each with its own `tsconfig.json`, `pkg-00` declares `makeWidget`, the others import it) and on typescript-eslint (tsgo):

- 20, 40 and 160 packages: `groot refs makeWidget` exit 2, `at least 1 match ... the search was cut`.
- `scripts/tool.ts` outside `include`, a tsconfig with `include: ["index.ts"]`: `groot refs buildAll` exit 1, `no symbol named "buildAll"`; with `index.ts` declaring it too, the rename wrote into `index.ts` only.

## Decisions without the user

- **Budget numbers (item 2).** Measured on the built shell bin (tsgo, macOS arm64), a name held by every package, `refs <name>`; peak is the summed RSS of node and tsgo, sampled every 20 ms:

  | packages | budget 16 | budget 50 | budget 100 | budget 200 |
  | --- | --- | --- | --- | --- |
  | 20 | cut | 0.12 s, 119 MB | 0.13 s, 122 MB | |
  | 40 | cut | 0.18 s, 162 MB | 0.18 s, 157 MB | |
  | 80 | cut | cut | 0.38 s, 211 MB | |
  | 160 | cut | | cut | 1.62 s, 357 MB |

  The cost grows about 1.3 MB and 5 ms per extra project on tiny packages. On typescript-eslint (about 30 projects) `refs AST_NODE_TYPES` went from cut to an answer at budget 50: 1.04 s and 1086 MB against 1.34 s and 1032 MB (the 1 GB is the repo itself, not the extra projects). The shell bound is 100 projects, 100 dependent files and 200 open files per server: 100 projects cost about 0.4 s and 210 MB on the generated repo on the generated repo, about 1 s on typescript-eslint, and the process exits afterwards. A name in more projects than that is still marked cut, so the shell lists and `rename` refuses. The MCP server's numbers stay: nothing in the data says they are too small for a server that repeats calls, and its memory is held for hours.
- **Isolated files are opened after the project picks, in a root with configs.** The earlier decision (an isolated file is never the project's pick, and does not count as its open file) stays; the files are opened as extra, whole-word first, within `maxDocs - open`. A root where every file is isolated keeps its rule.
- **`dryRun=true` becomes `--dry-run` in one-shot text** for the warming and import-stuck refusals of rename and move. The warming note `(server warming up ... retry)` is unchanged: a new process may be warm sooner (the disk cache is warm), and it makes no claim about what was searched.
- **Git listing instead of a walk with ignore rules.** One `git ls-files -z --cached --others --exclude-standard` per scan; the walk keeps a folder only when a listed file is below it, a listed nested repository (`name/`) or submodule (a listed name that is a folder on disk) is walked whole. Tracked files stay even when a rule would ignore them (git's own meaning). An empty list falls back to the old walk (a root inside a parent repo whose rules hide everything is not a sign that the project is empty). Not locked: D2 chose "no git listing" for `fix-missed-refs` as a minimal version; §1 locks nothing about the walk; the user asked for this change.
- **One git listing per call, names compared in NFC (review).** The scans of one call (each provider's warm-up scan, the dependents, the mentions) run before any write and share one `git ls-files`: a shell `refs` by name on typescript-eslint (7.5k files, about 75 ms per listing) went from 4 listings to 2 (one per tool call). git prints names precomposed on macOS while the folder listing keeps a decomposed name as stored, so both sides are compared in NFC; before, a folder named in NFD was dropped from the scan.
- **Review fixes to the git filter and the open-file room.** Names are also compared case-folded (a folder whose case changed on disk only stayed in the index under its old case and was dropped); a case-folded match keeps a file at worst, as the walk without git did. git runs without `GIT_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE` and `GIT_COMMON_DIR`, so a repository named by the environment is not taken for the root's. In a root with projects, the isolated-file opens count only the open files that hold the query and one open file per loaded project (both touched first), not every open document: before, a long-lived MCP server whose 50 documents were open opened no isolated file again, and every later name search was cut.
- **Review numbers (typescript-eslint after `bun install`, tsgo, summed RSS):** `refs simpleTraverse` (3 packages) main 0.79 s / 0.8-1.1 GB, branch 0.95 s / 1.05 GB; `refs getParserServices` (a list of 2) 0.55 s / 0.72 GB against 0.64 s / 0.72 GB; `refs AST_NODE_TYPES` (10 packages) main 0.68 s / 0.79 GB and cut, branch 1.1 s / 0.83 GB with the answer. Budgets 25, 50 and 100 give the same output and memory there: the GB is tsgo on the repo, not the bound. On hono `refs getPath` grows from 350 to 455 MB with the MCP budget as well: the isolated files that hold the name are opened now. The bound stays 100: 50 cuts the 80-package repo, and no measured real repo paid for the higher bound.
- **Not changed:** the result filter of `lsp_workspace_symbol` (provider ignored folders only: a gitignored generated file that a project includes is still shown when the server reports it), the pre-call disk scan for tsgo (it tells the server about changes; it is not a search), and the write refusals.

## Risks / Trade-offs

- A gitignored file that a tsconfig includes is no longer a candidate for the dependents step and the mentions list. The project it belongs to is still loaded by any other file, and the server still reports its symbols.
- One `git ls-files` per scan (a few tens of ms on a large repo) also in the MCP server; it spawns `git`, so a missing `git` only means the old walk.
- The wording "search these files as text" is for a one-shot process; the MCP text keeps "repeat the call".
