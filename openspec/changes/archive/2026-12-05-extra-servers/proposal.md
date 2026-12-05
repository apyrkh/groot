## Why

In a TSX file, `groot def card src/Card.tsx:9` on `styles.card` answers the `declare module "*.module.css"` line, and `groot hover` answers `string`: true for TypeScript, useless for the agent. The CSS Modules server knows the rule (`Card.module.css:2`). Spike S19 showed that a known extra server, asked next to the language server only for what it declares, gives right answers, and that merged answers labelled by server follow the rule "several matches are listed, never picked" (D10 item 6, Part B step 6, "Spike S19 result").

## What Changes

- **Extra servers**: known servers, each one an entry in code, asked next to the language's server for the same file. The first and only entry: CSS Modules (`cssmodules-language-server`), for `.ts .tsx .js .jsx` files that import a style file.
- Found in the project's `node_modules/.bin`, then on PATH. Never bundled, never downloaded. Not found: answers do not change, no note, no delay.
- Asked only for `def` and `hover` at a place the agent gave (`groot def card src/Card.tsx:9`, `groot hover card src/Card.tsx`), and only when the server declares the request. `def <name>` without a file does not ask it (the server has no symbol search). `refs`, `brief`, `rename`, `impl`, `check`, `outline` never ask it.
- Answers are merged by place. When more than one server answered, each `def` place and each `hover` text is labelled with its server (`[typescript]`, `[cssmodules]`). One server answered: the output is the same as today.
- A `def` place in a CSS file prints its line as today; with the body (the shell default) it prints the enclosing CSS rule from groot's own CSS parse.
- A deadline per extra server (start and request). A server that misses it is killed, not shut down politely; a late or failed server adds one short note line. The language server's answer is never held longer than the deadline.
- "Ready after initialize": a server that sends no progress and no diagnostics is ready when `initialize` returns (no readiness wait, no warming note).
- `groot status` lists the extra servers: found, or not found with the install hint.
- `GROOT_EXTRA_SERVERS=off` turns them off. No config file.
- `--help` and the README get one line each. The instructions block does not change.

## Capabilities

### New Capabilities

- `extra-servers`: known extra servers next to the language server: lookup, when they are asked, merge and labels, deadline and kill, off switch.

### Modified Capabilities

- `server-status`: the found block also lists the extra servers.

## Impact

- Code: `src/providers/types.ts` (an `ExtraServer` declaration), `src/providers/web/` (the CSS Modules entry and the list), `src/core/{tool-core,registry}.ts` and a new `src/core/extra-servers.ts` (lookup, fan-out, deadline, kill), `src/lsp/{server-readiness,server-supervisor,server-handle}.ts` (ready after initialize, kill), `src/tools/{definition,hover}.ts` and their formatters, `src/tools/format/status.ts`, `src/shell/shell.ts` (a place given), `src/boot.ts`.
- Dev dependency: `cssmodules-language-server` 1.5.2 (for one real-server test). Not a runtime dependency.
- Output: new goldens for merged `def` and `hover`; no change for a project without the server.
