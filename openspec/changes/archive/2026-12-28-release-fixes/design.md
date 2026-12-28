# Design

## 1. Swapped pairs

Cause, in TypeScript (`findAllReferences`): a rename answer has a prefix or a suffix (`Crash: ` or `: Crash`) by the kind of each reference: did the search go from the property to the local variable, or back. When the rename starts at the name of a class, the server takes a special way (`addClassStaticThisReferences`) that drops this kind, and the default is the wrong side for a class. Both engines have it. Seen for `class`, `abstract class` and `class` + `namespace`. An interface first, a `const` with a class expression, `export { Boom }` and functions start elsewhere and are right.

Both engines also give one side where both are uses: `const mock: typeof lib = { Boom }` becomes `{ Crash: Boom }`, and `Boom` is gone.

Decision: groot does not trust the side for any symbol. When an edit keeps the old name, it shows the server the old texts with each shorthand written out (`{ Boom: Boom }`, by `withTexts`) and asks for the references of the declaration. Each side that is one gets the new name; when both are, the shorthand stays one. Then it asks in the edited texts: the new name must be a reference there. Where it is not, the type still asks for the old name (`Pick<T, "boom">`, a union), and the rename is refused.

- An alias (`new as old`) is not written out: the server is right there, and the alias is a symbol of its own. The provider says which edits are a key and a value.
- No other syntax is read, so nested patterns, defaults, parameters, `for … of`, assignment patterns and literals need no rule of their own.
- Cost: two more requests, only for a rename that keeps an old name.

The check of a name in use then sees two harmless changes, which it must not take for a clash: `export { New as Old }` to `New as New` adds the uses of what the alias stands for, and `{ old }` to `{ old: new }` parts a variable from its property. The first are looked up in the old texts; the second still have the old name.

Rejected: a rule by syntax (is this `{` a pattern or a literal?), which needs a parser and can be wrong; to start the rename at another place, which a class with no use does not have.

## 2. Command after a kept name

The place is computed in the new text. Applied: one place in the same line, several places one ready command per line, the last place of a source line first. A dry run has the place in the text as it is and no command: it would rename another thing before the first rename is done.

## 3 and 4. What `mv` lists

For each relative path in a string, the provider gives the files that it can lead to, best first (as now); a `?query` or `#hash` is not a part of the path. The first one that exists is its target. In the moved file, targets of any kind count (a stylesheet, a folder), so groot looks at the disk for the paths of that file.

- It is listed when the target is the moved file, or the string is in the moved file, and the same string no longer leads there after the move.
- When its target is another file, it is never listed, also when the text looks like the old path.

Other text (comments, aliases) is listed when it can be a path to the file: the old folder and name (`util/math`), or, when the name changes, a path that ends in the name after `.`, `..`, the old folder or an alias (`@/math`), or the name with its extension (`math.ts`). The plain word and paths through other folders (`/api/math`) are not.

## 5. `impl`

The server follows the type annotation of a value up to its type name, so a value whose type holds `T` anywhere counts. The provider reads the annotation on the line: the type must be `T` itself at the top level (`T`, `T<X>`, `ns.T`, a union, `Readonly<T>`). An array literal without such an annotation is no implementation. No note: nothing is missing.

## Friction

- a: above. b: the note goes away. The edits it counts name the same path before and after, so nothing is ever missing.
- c: closest names come from the words of the source files (at most 2 changes, or 1 for a short name), and only words that the server knows as symbols are shown. Only on the error path.
- d: in the shell, before the core runs. e: test names by the test calls of the file, as `refs --tests`; uses that are no calls are counted from the references that `brief` has already.
- f: into the folder, as `mv` of the shell does; also for `src/new/`, since groot makes missing folders.
- g: in the one note function, for every command.

## Decisions without the user

- The other uses in `brief` are listed by place, at most 3, with no name: a name costs a request for each file. Calls in several tests of one file stay one caller (`test("a") +3 tests`): one caller for each test pushed the callers in the source out of the five places.
- A kept old name that is of a package (`import { test as check } from "bun:test"`) is not listed: the server refuses a rename there.
- An importer that only has paths with a query does not stop a move when the server gives no edit: no server edits such a path.
