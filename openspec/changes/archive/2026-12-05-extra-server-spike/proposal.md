## Why

D10 item 5 (Part B, step 5). Step 6 (`extra-servers`) wants groot to use more language servers than the TypeScript ones: known extra servers (CSS Modules, CSS variables, Tailwind) and custom servers by config. Two things are not known, and both decide the shape of step 6:

- groot tunes every server it uses today (readiness, symbol labels, name lookup). How good are the answers of a server that gets standard LSP requests only, with no tuning?
- Today one provider owns one file. An extra server claims files that TypeScript already owns (`.tsx`). How does groot show two answers for one place without guessing?

This spike answers them at $0 (no LLM calls), before any product item is planned. It also says what a declarative server ("name + extensions + command") needs in the code.

## What Changes

- Add one spike script `spikes/s19-extra-server.ts` (S19) with its helpers in `spikes/s19/`. It builds a small scratch project (TSX + `*.module.css` + a tokens CSS file) under `spikes/.cache/s19/`, installs the extra servers there, and drives them through groot's own LSP client, tools and core (`src/` is imported, not changed).
- A thin prototype inside the spike: a generic provider made from "name + extensions + command", and three ways to combine the answers of two servers. Not a product path, no command, no config file.
- A fake language server in the spike (missing, crashes, hangs, slow) to measure what a bad extra server does to the TypeScript answer.
- Commit raw results as `spikes/results/s19-extra-server.json` (no local paths).
- Write a "Spike S19 result" block into `docs/project-context.md` (D10): what was measured, the answers, and a recommendation for item 6 with a concrete proposed shape (how a server is declared, how several answers are shown, what `groot status` lists, the smallest config and whether env vars alone could do it). Mark D10 item 5 as done.
- No tool, no command, no change in `src/`, no change to a locked decision.

The spike answers these questions:

1. How good are the answers of the CSS Modules server with standard requests only: definition, hover, references, rename (dry), document symbols, diagnostics? For each: works, empty, wrong or not supported, with time and memory.
2. How does groot combine several servers on one file without guessing? Compared on real answers: all answers labelled by server; a fixed priority per request; merge and de-duplicate by location. Also document sync and start cost with two servers on one file, and what a missing, crashing, hanging or slow extra server does to the answer.
3. What does a generic path need in the code: which parts of `LanguageProvider` and `Engine` are language knowledge that a generic server does not have, and what degrades?
4. If cheap: question 1 again on the CSS variables server, to see whether "standard requests only" holds beyond one server.

## Capabilities

### New Capabilities

### Modified Capabilities
- `engine-spikes`: the S19 result goes into D10 with a recommendation for item 6; a spike that needs an extra language server installs it into its scratch project, not into the repo.

## Impact

- New: `spikes/s19-extra-server.ts`, `spikes/s19/` (fake server, fixture text), `spikes/results/s19-extra-server.json`, a run section in `spikes/README.md`.
- Changed: `docs/project-context.md` (S19 result block in D10; item 5 marked done).
- No change to `src/`, the README, root or spike dependencies, CI or `npm pack`.
- Network once: `npm install` of two small servers into `spikes/.cache/s19/` (git-ignored). No accounts, secrets, publishing or global installs.
