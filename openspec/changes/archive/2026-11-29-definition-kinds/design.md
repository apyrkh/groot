## Context

- `lsp_definition` asks `textDocument/definition` and prints up to 5 targets, each as `<symbol> → <path>:<line>:<col>` plus the source line.
- `lsp_references` opens dependent projects before it asks (A5 step 3) and asks again while the count changes. Implementations need the same: an implementing class in another project is invisible until that project is loaded.
- `ServerCaps` has no `typeDefinition` or `implementation` flag. `outline` shows the pattern for a missing capability: a one-line error.

## Goals / Non-Goals

**Goals:**

- `kind` on `lsp_definition`, default unchanged; goldens for each kind on both TS engines.
- Cross-package implementations found reliably.
- Language-free tool code.

**Non-Goals:**

- No new tool, no `declaration` kind, no subtype hierarchy (Part B).
- No change to readiness, sync or lifecycle.

## Decisions

### Data flow

```
lsp_definition {kind} ─► locate ─► (implementation: openDependents) ─► request(<method for kind>)
                      ─► dedupe/sort ─► page (offset) ─► read lines ─► formatDefinition (pure, goldens)
```

- Method by kind: `definition`, `typeDefinition`, `implementation`. Capability flags `definition`, `typeDefinition`, `implementation` in `ServerCaps`. The client declares `typeDefinition` and `implementation` with `linkSupport: false`.
- The stale-file retry stays for all kinds (it works on the page).
- For `implementation` the ask is repeated up to 3 times while the count changes, after dependents were opened (same rule as references).

### Output

- Same target lines for all kinds. `implementation` adds the header `<symbol>: N implementations` (`1 implementation`; ` (showing a-b)` when the page is not the whole list).
- Cut line: `+K more → offset=<next>` for every kind.
- Empty: `no definition found ...` (unchanged), `no type definition found ...`, `no implementations found ...`.

## Decisions without the user

- **`offset` argument, page sizes 5 and 20.** A2 says every truncation gives a way to get more. Implementations of a popular interface can be many, so `implementation` shows 20 per page; the other kinds keep 5. One shared `offset` keeps the schema small (about 30 tokens).
- **The `+N more` line of the default kind now says `→ offset=K`.** The v0.1 line had no hint, which broke the A2 rule. Output for 5 or fewer targets is unchanged. The old golden `fmt-definition-many` is updated.
- **Implementations are sorted by path and position and deduplicated.** Servers return them in no stable order; references already sorts.
- **Capability errors name the fallback:** `this language server has no type definition support; use lsp_hover` and `... no implementation support; use lsp_references`.
- **Fixture files are new** (`shape.ts` in `core`, `app-a`, `app-b`), so no existing golden or line number changes. Because `include` is `src`, they are part of the projects; diagnostics goldens of existing files are not affected.
- **`implementation` also asks from use sites, when the engine says so.** ts-ls answers an implementation request from the declaring package with nothing for classes in other projects, even after the dependents are open; asked from a use site (an importing file) it finds them. The engine flag `EngineSetup.implementationFromUseSites` turns this on (ts-ls and vtsls, both tsserver); tsgo finds them without it. With the flag, after the dependents step the tool asks for references once (with the declaration, as `lsp_references` does), takes the first use in each other file (at most 8 files, in path order, so paging sees the same list) and merges the answers from those sites. Cost on ts-ls: one references call per tool call, and up to 8 small requests per ask.
- **Header only for `implementation`.** For `definition` and `type` the arrow line is enough and the v0.1 shape stays.
- **Benchmark not re-run.** This item has no benchmark criterion; the schema budget test guards the tool description size.

## Risks / Trade-offs

- [ts-ls and tsgo differ in implementation results (for example the interface member itself)] → goldens on both engines show the real answers.
- [Dependents scan on a very large repo costs time] → same cap as references (12 files).
