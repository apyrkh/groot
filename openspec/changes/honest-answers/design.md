## Context

See proposal.md for the evidence. What exists today:

- The tree scan (`scanTree`) lists the files of a root once per step, with git ignore rules and the provider's ignored folders. With `others` it also lists the files no provider claims (`groot grep` uses that).
- `rename` and `mv` already scan the provider's own files for text mentions of the old name or path (`findMentions`) and list them. Files that no provider claims are never read there, so an `.astro` importer is silent.
- `impl` prints whatever `textDocument/implementation` returns. Probe (scratch project, groot 0.7.0): tsgo and typescript-language-server 6.1.0 return the same 7 targets for an interface: two classes (at the class name), a class expression (at `class`), and four object literals at their `{`: `return {`, `const nullStore: Store = {`, `const other = { … } satisfies Store`, and a default parameter value. For a method (`impl Store.get`) both return the property inside each object literal.
- `grep <folder>` keeps only files of the scan; under `node_modules` the scan keeps nothing, so the folder is "no file to search".
- The registry builds `(supported: …)` from every provider, frozen ones included.

## Goals / Non-Goals

**Goals:** say when an answer did not look at files that can use the name; drop object literals from `impl` without dropping real implementations; `grep` in a folder the scan skips; a supported list without frozen languages.

**Non-Goals:** reading `.astro`/`.vue` files with a server, editing them in `rename`/`mv`, refusing a write because of them, member implementations inside object literals (`impl Store.get`).

## Decisions without the user

- **The list lives in the TS provider.** New optional `LanguageProvider.textOnlyExtensions`: files that can use this provider's code but that no server of the provider reads. TS: `.astro .vue .svelte .mdx .html`. The core only counts; it has no extension list. A file that some provider claims is never in the list (the scan puts claimed files in `candidates`, so a later provider for one of these extensions takes it out at once). Alternatives: a core constant (breaks "language details only in a provider"), every unclaimed file (Markdown, JSON, CSS: noise, and a `.md` that names a function is not a use).
- **`mv` counts sibling imports.** No server edits the files it does not read, so on a pure move they are counted as the search after a move with no edits searches: the old name alone inside the old folder (`./store`), `<parent>/<stem>` elsewhere; in the same walk as the other mentions (review fix).
- **One scan option, one counting function.** `scanTree` gets `extensions`: unclaimed files with one of them go to `extra`; they count toward the walk limit like `others`. `findMentions` (rename, mv) passes the provider's list, so its walk also gives the extra files and the count is part of `MentionsResult` (`unread`). `refs` and `brief` get the count through a new tool-context call `unreadMentions(handle, name)`, which runs one more walk; the git listing is already shared per call. Measured: a walk of a 3.7k-file repo takes about 20 ms after the first git listing; the files read are only the extra ones, and only when they hold the name as text (a `includes` test before the regex). No memo of the walk: the cost does not pay for the change to the scan callers.
- **What counts.** Whole word with the provider's identifier rule (the dependents regex) for a name; the `mv` pattern of "Text mentions not updated" for a path (pure move: `<parent>/<stem>`; else the stem). `N` counts lines with a match, as the existing mention block counts lines. Files over 1 MB are skipped, as in the dependents step.
- **The wording.** `(also <N> text mentions in <M> <exts> files, not checked)`; `rename` adds `, not renamed`, `mv` adds `, not updated`. The extensions tell the agent where to look; the files are not listed (the note stays one short line; `groot grep -w <name>` lists them). `at least` when the walk limit cut the scan. No note without a match. The note goes before the warming note, after the existing notes.
- **No refusal.** A rename or move still writes when such files hold the name: groot cannot tell a use from a word in prose there, and refusing would block every rename of a common word. The note after the write tells the agent what to check.
- **Nameless object literal rule (provider hook).** New optional `LanguageProvider.namelessImplementations` (`label`, for the note, and `test(lines, index, column)`), so the tool code has no TS word. TS: the target starts at `{` and the text before it (same line; or the end of the previous non-blank line when nothing is before it) does not end in a binding: `const|let|var <name>[: <type>] =`, a class property `<modifiers> <name>[?|!][: <type>] =` at the start of the line, or `export default`; a member assignment (`this.store =`, `module.exports =`) also names it. A `{` after an open `(` is an argument or a default value, and a "class property" whose previous line ends in `(` or `,` is a parameter of a signature over several lines (review fix). So a typed const (`const nullStore: Store = {…}`), a `satisfies` const and a class property stay: they have a name an agent can search for and reuse, they are what "implementations" means in a codebase. `return {`, an argument, an array item, a property value and a default parameter go: they have no name, and in the evidence they were mocks in tests. The rule is the same for both engines (same targets in the probe).
- **A note for what was left out.** `(<n> object literals without a name left out)`: groot does not hide what it drops; the agent can still find them with `refs`. Counted before paging, so the header count and the pages are about the kept targets only.
- **Members unchanged.** `impl Store.get` still lists the properties of object literals: telling a nameless literal from a named one there needs the enclosing object, not a line. Left for later if it shows up in use.
- **Reading files for the rule.** `impl` now reads every target file (it read only the page before). Implementations are few, files are read once each, and the `{` test runs only on targets of a `file:` URI.
- **grep on a skipped folder.** A folder argument inside the root under which the scan keeps no file is walked on its own with the same `scanTree` (`others: true`), rooted at that folder: git lists nothing inside an ignored folder, so the scan walks it plainly. Below the named folder no folder is skipped but `.git` (review fix: nested clones in a gitignored `vendor`): a first try kept the provider's ignored folders and missed `node_modules/<pkg>/dist`, where most packages ship their code. A nested `node_modules` is walked too; the walk limit bounds it, with its note. Paths are made relative to the root again. This also covers a gitignored folder, the same rule as a file named as an argument. The error stays for a folder with no file at all, as `no file to search under <folder>` (the old "(git or groot ignores it)" is no longer true there).
- **Frozen providers.** New optional `LanguageProvider.frozen`; Python and Java set it. The registry lists only non-frozen extensions; when all are frozen (a test setup), all are listed. Their files are still served (D9 froze them, it did not remove them).

## Risks / Trade-offs

- [A common word (`title`, `data`) in `.html` or `.mdx` prose gives a note with a large count] → The note says "text mentions" and "not checked": it is a count, not a claim, and it is one line.
- [A default parameter or an argument object can be a real implementation an agent wants] → The note counts them, and `refs` on the interface finds them.
- [An object literal bound over several lines in an unusual form (`const x:\n  Store = {`) counts as nameless] → The previous-line rule covers `=` at the end of a line; other forms are rare.
- [One more walk per `refs`/`brief` call] → about 20 ms on a mid-size repo; none when the provider has no list.

## Migration Plan

None: output changes only; goldens are updated in the same change.
