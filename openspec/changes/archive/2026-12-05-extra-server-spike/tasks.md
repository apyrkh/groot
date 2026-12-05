## 1. Harness

- [x] 1.1 Write the scratch project builder in `spikes/s19-extra-server.ts` (files from design.md, pinned `npm install` into `spikes/.cache/s19/proj`); verify the folder builds from an empty cache and both server binaries are in `node_modules/.bin`
- [x] 1.2 Write the generic provider (`name + extensions + command`) and the spike-only raw-request tool over `createToolCore` from `src/`; verify one raw `textDocument/definition` on `styles.card` returns through groot's client
- [x] 1.3 Write `spikes/s19/fake-server.mjs` (modes: exit at start, no `initialize` answer, no request answer, delay); verify each mode by one call

## 2. Measures

- [x] 2.1 Question 1: the CSS Modules server alone, the six requests at the fixed places, raw verdict plus groot's tool text, cold and warm times (median of 5), RSS, and the readiness wait with both settings
- [x] 2.2 Question 2: the seven cases through TypeScript and the extra server, the three combiners, scored by the rule in design.md
- [x] 2.3 Question 2: cold cost of TypeScript alone against TypeScript plus the extra server; the sync check after a disk edit of the TSX and the CSS file
- [x] 2.4 Question 2: the bad-server modes with today's timeouts and with a deadline; time to the answer and time of `dispose`
- [x] 2.5 Question 3: run the groot commands against the generic-only core, and sort the `LanguageProvider` and `EngineSetup` members into the three groups of design.md
- [x] 2.6 Question 4: the question 1 run on the CSS variables server (skip and record why if it takes more than about an hour)
- [x] 2.7 Save `spikes/results/s19-extra-server.json` (no file bodies beyond the scratch fixture lines, no local paths); add the run section to `spikes/README.md`

## 3. Record

- [x] 3.1 Write "Spike S19 result (2026-12-05)" into D10 of `docs/project-context.md`: what was measured, the answers to the four questions, the recommendation for item 6 with the proposed shape (declaration, several answers, `groot status`, the smallest config, env vars alone); verify every number matches the JSON
- [x] 3.2 Mark D10 item 5 as done (2026-12-05) with one line; change no locked decision and no other item
- [x] 3.3 Record build deviations in design.md
- [x] 3.4 Run `bun run verify`; confirm `git diff --stat main -- src` is empty
- [x] 3.5 Scan the diff for private data: `git diff main | rg -i "/Users/|/home/|gmail|@[a-z0-9-]+\.(com|org|net)"` finds nothing that is not a public package or URL
- [x] 3.6 Stop leftover language server processes (`pgrep -fl "tsgo|typescript-language-server|tsserver|css|fake-server"`)
