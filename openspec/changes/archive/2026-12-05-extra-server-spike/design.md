## Context

- Today a file has one provider (`ProviderRegistry.providerFor` takes the first that claims it), and a provider is full of language knowledge: root and project markers, ignored folders, readiness numbers, outline labels, name rules, symbol ranks. An engine adds per-server knowledge (`EngineSetup`: configuration answers, readiness strategy, workspace symbol tricks).
- `groot status` (D10 item 3) asks each engine where its binary is (`Engine.locate`), without starting it.
- An earlier probe (2026-12-05, own LSP client, outside groot) found for `cssmodules-language-server` 1.5.2: capabilities are definition, implementation, hover and completion only; `styles.card` in TSX goes to the rule; tsgo alone goes to the `declare module "*.module.css"` line. This spike repeats that through groot's client and tools, and adds the parts the probe did not have: groot's readiness and tool behaviour, the combination, the failure cases.
- The package README names the same problem for editors: with two servers that answer definition and hover "there can be races", and the workaround is to switch one answer off by hand.

## Goals / Non-Goals

**Goals:** measured answers to the four questions of the proposal; a recommendation for item 6 with a concrete shape.

**Non-Goals:** a product path, a command, a config file, a change in `src/`; a value test with agents (A/B); servers beyond CSS Modules and CSS variables; large repos.

## The scratch project

Made by the script under `spikes/.cache/s19/proj` (git-ignored), so the run is repeatable:

- `src/Card.module.css` (classes `.card`, `.title`, `.card-header`, `.card` again inside `@media`, a `var(--brand)` use), `src/tokens.css` (`--brand`, `--space`), `src/Card.tsx` and `src/App.tsx` (uses of `styles.card`, `styles.title`, `styles.cardHeader`, `styles["card-header"]`, `styles.missing`, an inline `var(--brand)`), `src/env.d.ts` (`declare module "*.module.css"`, a minimal JSX namespace, so no React install), `tsconfig.json`, `package.json`.
- `npm install` there, with pinned versions: `cssmodules-language-server@1.5.2`, `css-variables-language-server@2.8.4`. The servers are then in the project's `node_modules/.bin`, the first place item 6 would look.
- TypeScript: groot's default engine (tsgo from the bundled TypeScript 7).

## How the servers are driven

- **Generic provider (the thin prototype).** A function in the spike makes a `LanguageProvider` and an `Engine` from `{ name, extensions, command, args }` only. Everything else gets a neutral default (no markers beyond `package.json`, no labels, no name rules, `configuration` answers `null`). Language ids come from a small extension table (LSP needs one per document).
- **groot's own stack.** `createToolCore` from `src/` with groot's real tools, plus one spike-only tool that sends a raw request through the server handle and returns the raw result, the capabilities and the process id. So each measure has both: the raw LSP answer (works / empty / wrong) and the text an agent would get from groot today.
- **Question 1.** One core with only the generic provider. Requests at fixed places with an expected target written in the script. Verdict per request: `works` (the expected target), `empty`, `wrong`, `unsupported` (capability missing or method error). Time: cold (new core, first answer) and warm (second answer), median of 5. Memory: process-tree RSS after the answers. Readiness is part of the answer: the run records how long groot's readiness rule waits for a server that sends no progress and no diagnostics, with the TypeScript numbers and with a "ready after initialize" setting.
- **Question 2, combination.** Two cores on the same file (TypeScript provider; generic provider). The same position goes to both in parallel. Three combiners over the raw answers, as plain functions in the spike: (a) every answer, labelled by server; (b) fixed priority per request, in both orders, first non-empty wins; (c) merge and de-duplicate by location, each place labelled with the servers that gave it. Cases, fixed before the first run: `def styles.card`, `def styles.cardHeader`, `def` on the import path of the CSS Module, `def Card` (a TypeScript symbol), `def styles.missing`, `hover styles.card`, `hover Card`. Per case and combiner: is the right target in the answer, is a wrong or noise target in it, is a true answer hidden, size in characters.
- **Question 2, cost and sync.** Cold wall time of one `def` with TypeScript alone against TypeScript plus the extra server in parallel (median of 5, new cores each run), RSS of each server. Sync: in a long-lived core, a line is added on disk at the top of the TSX file and of the CSS file between two calls; both servers must answer with the moved lines.
- **Question 2, bad servers.** `spikes/s19/fake-server.mjs` speaks minimal LSP in modes: binary missing, exits at start, never answers `initialize`, never answers the request, answers after a delay. For each: the time to the combined answer when groot waits for every server with today's timeouts, and with a deadline for extra servers (the TypeScript answer is printed when the deadline passes, with one line that names the server that did not answer); and the time `dispose` needs after it (a one-shot shell call ends only then).
- **Question 3.** From reading the code and from what the prototype had to fill in: a list of `LanguageProvider` and `EngineSetup` members sorted into "needed for any server", "language knowledge with a safe default", "language knowledge with no default (what degrades)". Each groot command run against the generic-only core to see what it prints today.
- **Question 4.** The same question 1 run for `css-variables-language-server` (it needs a non-null `workspace/configuration` answer, known from the probe; that itself is evidence for the config shape).

## Verdict rules (fixed before the run)

- "Standard requests only is good enough" holds for a server if every request it declares in its capabilities gives `works` on the fixed places, with no per-server code beyond start options that a config line could hold (command, args, initialization options, configuration answer). A request the server does not declare is `unsupported`, not a failure: groot says "not available".
- A combiner fails the owner's rule ("groot does not guess; several matches are listed, never picked") if on any case it hides a true answer of one server or shows a wrong target without saying who gave it.
- An extra server "does not hurt" if, with it healthy, the cold answer is at most 20% or 100 ms slower than TypeScript alone (the larger of the two), and with it broken the TypeScript answer still comes, within the deadline.
- Recommendation for item 6: "build as planned" if both hold for CSS Modules and the generic path needs no per-server code; "build smaller" if only a part holds (the result says which part); "do not build" if the answers are wrong or the combination cannot follow the rule.

## Decisions without the user

- Spike number S19 (S18 is the last one in the project context).
- The result block goes into D10, after the item list, as S13-S18 sit in D8 and D9.
- Servers are installed into the scratch project under `spikes/.cache/s19/` with npm, not into `spikes/package.json`: the task says spike dependencies go into the scratch project, and it is where item 6 would find them.
- The prototype is two cores side by side plus spike functions, not a change of `ProviderRegistry`: `src/` stays untouched, and the evidence (raw answers, times) is the same.
- One TypeScript engine (tsgo, the default). ts-ls with the CSS Modules plugin was already probed and is not the direction (tsgo has no plugins).
- Question 4 uses the CSS variables server, not Tailwind: Tailwind's server has no definition and needs about 480 MB and a Tailwind install (the earlier probe), so it costs more and tells less about "standard requests".
- Timing is in-process (new core per cold run), not through `node dist/groot.js`: the two arms differ only by the extra server, so the difference is what matters. Results are for macOS arm64 only.
- The deadline for extra servers in the prototype is a number chosen after the healthy cold times are known; the result records it and why.
- The 20% / 100 ms rule and the verdict rules above are my choice, set before the first run.
- No A/B with agents: the spike is $0. A value test belongs to item 6, if it is built.

## Risks / Trade-offs

- [A tiny scratch project says nothing about large repos] → noted as a limit; the CSS variables server scans all CSS files at start, so its start time is recorded with that warning.
- [One or two servers are not "any server"] → the result says which findings come from the protocol (general) and which from these two servers.
- [The prototype combines outside the registry, so real integration cost is estimated, not measured] → question 3 lists the code places a real path would touch.
- [In-process timing hides Node start time] → it is the same in both arms.

## Build deviations (recorded at apply time)

- Context7 has no entry for `cssmodules-language-server`; the start facts come from the package README and its `lib/cli.js` (stdio, no arguments), as the task allowed.
- Question 1 got one more measure: the verdict of the first answer of every cold run, and the time to the first right answer. It was added after the CSS variables server gave an empty first answer in every cold run (a silent index).
- The cold cost phase was run with 10 runs, not 5: the first run of 5 came right after a 30 s wait of another phase and was noisy (69 / 158 ms against about 30 / 65 ms in four other runs). The committed numbers are from the run of 10.
- The combine phase reads a bare absolute path as a file (the CSS Modules server returns one for the import path, where LSP wants a `file:` URI). Question 1 records it as "wrong shape".
- "Ready after initialize" is a zero readiness cap in the prototype: groot's rule has no such setting. The false "still loading after 0.0 s" note that it causes is part of the result.
- The deadline for extra servers is 1,000 ms, chosen after the healthy cold times (under 120 ms for both servers).
- The bad-server cells run three times each (the two cells that wait for the 30 s and 40 s timeouts once; `S19_FAST=1` leaves those two out). A first version ran each once and its deadline timer was not cleared, which gave false slow stops.
- The branch was rebased onto `main` after `honest-answers` and `tsx-answers` were merged, and the whole spike was run again on that code; the committed numbers are from that run.
- The null-configuration check of the CSS variables server asks three times: the crash comes after the first request may have passed.
- Question 3's "commands against the generic-only core" are the tool calls of the question 1 run plus `lsp_workspace_symbol` and `symbol_brief` (`otherCommands` in the result file); no separate phase.
- The server log lines in the result file come from the last phase run only; the facts used in the result block are in the phase data.
