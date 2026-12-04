## ADDED Requirements

### Requirement: The tree scan skips what git ignores
The scan of the root that the warm-up, the dependents step and the text mentions of a rename or move use SHALL skip what git ignores when the root is in a git work tree, on top of the provider's ignored directories. It SHALL take the files from `git ls-files --cached --others --exclude-standard`, run through the runtime adapter (the core SHALL NOT use `node:` or `Bun.*` for it): a folder is walked only when a listed file is below it; a nested repository or a submodule is walked whole; a tracked file is kept. When the root is not in a git work tree, git is missing or fails, or the list is empty, the scan SHALL be as before. The refusal of edits in ignored paths SHALL NOT change.

#### Scenario: Ignored folder
- **WHEN** `.gitignore` lists `generated/`, `generated/x.ts` holds the name of a rename, and `scripts/note.ts` mentions it in a comment
- **THEN** the text mentions list `scripts/note.ts` and not `generated/x.ts`

#### Scenario: No git
- **WHEN** the root has no git work tree
- **THEN** the same files are scanned as before

#### Scenario: Nested repository
- **WHEN** an untracked folder is a git repository of its own
- **THEN** its files are scanned
