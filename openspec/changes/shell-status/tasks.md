Written for the owner's go on D10 item 3 (`shell-status`); the choices are in design.md.

## 1. Engines say where they are

- [x] 1.1 Add `Engine.locate()` and `LanguageProvider.envSettings` in `src/providers/types.ts`; make the TS lookups return found or missing (`lookupBinary`, `lookupTsgo`) and build `prepare()` on them with the same errors. Verify: the existing engine and tsgo tests pass.
- [x] 1.2 Implement `locate` for `typescript-language-server`, `vtsls` and `tsgo`; set `envSettings` in the TS provider. Verify: `test/providers/ts.test.ts (`TS engines: locate`)` on a fake runtime covers project, PATH, bundled, env, missing, wrong override, and a bundled script path.

## 2. One status text

- [x] 2.1 Add the found types in `src/core/status.ts`, `ToolContext.found()` in the tool core (first found engine `first`, the others `fallback`), and have `groot_status` print the found block and the one-shot header. Verify: formatter goldens for one-shot found, missing engine, set variables, no provider, and a session snapshot with the block; the old status goldens are unchanged.
- [x] 2.2 Add `groot status` to the command table, the help (still at most 45 lines) and the shell switch. Verify: `test/shell.test.ts` runs it on a fixture (no server started, exit 0, no local path in the text), and the parity test shows the same block over the `groot` tool and `groot_status`.

## 3. Docs and close

- [x] 3.1 Update `docs/project-context.md` (Part B step 3 and D10 item 3 now describe the command) and the README command list if it names the commands. Verify: `rg "groot status" docs README.md`.
- [x] 3.2 Run `bun run verify`, the leak scan, and `openspec validate shell-status --strict`; stop leftover language-server processes. Verify: all clean; `pgrep -fl "tsgo|typescript-language-server|tsserver"` is empty.
