## Why

The rescan of the usage project (2026-12-10T21:57Z to 2026-12-12, groot 0.10.x, 56 agents, 1,804 tool calls) shows where groot's answers made agents guess or fall back to `rg`, `sed` and `cat`:

- `outline` gives only the start line of a symbol (ranges only for tests). In about 8 cases agents guessed the end and read overlapping `sed` ranges.
- `outline` of `.tsx` files is noisy: 105 entries for an 803-line component file, 170 for another. One agent cut it with `| head -40`, two switched to `--exports`. Two causes: a component written as an arrow function with typed, destructured props is not seen as a function, so its parameters, anonymous callbacks and inline object properties are listed; and a `StyleSheet.create({…})` object lists every style key.
- `groot brief A B` answers only `file not found: B`; `def` takes several names. The agent fell back to `cat` and `rg`.
- The most common habit is `rg -n X file`, then `sed -n a,bp file` (about 360 of 518 range reads start near a line that an earlier `rg` printed). The instructions name only the `rg -n X -A20` form.

## What Changes

- **BREAKING** `outline`: an entry whose symbol ends on a later line is printed with its range, `<line>-<end>  <entry>`, for every language. Test entries keep their form.
- **BREAKING** `outline` of CSS: the group line is `<a>-<b>  <n> custom properties` (the range comes from the shared shape; the `(lines a-b)` text goes).
- TS outline labels: a `const` whose value is a function is labelled `function` also when its parameter list has nested brackets of any depth or spans many lines, so its locals are left out like those of any function.
- `outline`: more than 10 properties directly under a variable (`const styles = StyleSheet.create({…})`) become one entry `<a>-<b>  <n> properties`; a larger `--depth` lists them.
- **BREAKING** `brief` takes several names, each with an optional place, like `def`. A bare file name after a name is then a name, as in `def`.
- `refs`, `impl`, `hover` and `rename`: a second argument that is no place and no file gets an error that says the command takes one name.
- Instructions block: the `def` swap line names the two-step habit; the `outline` line says "line ranges". Copies regenerated.
- Version 0.11.0. `docs/project-context.md` records the rescan numbers and this item.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `outline`: ranges on entries; property groups.
- `ts-provider`: function-valued constants with a long or nested parameter list.
- `file-structure`: the CSS group line.
- `shell-command`: `brief` with several names; the one-name error.
- `agent-guide`: the swap line and the `outline` command line.

## Impact

`src/tools/format/outline.ts`, `src/tools/outline.ts`, `src/providers/ts/outline.ts`, `src/providers/web/css.ts`, `src/shell/shell.ts` (and its wording module), `src/guide.ts`, `skills/groot/shell-instructions.md`, `CLAUDE.md`, golden tests of `outline`, `package.json`, `docs/project-context.md`. No new dependency.
