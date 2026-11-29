## Context

`createServer` declares only `tools`. `gpt-tokenizer` is already a dev dependency and `test/mcp/schema-budget.test.ts` uses it. The bundle is built with `bun build --packages external`, so the guide must live in TypeScript, not in a file read at run time.

## Goals / Non-Goals

**Goals:** one guide, four channels (instructions, prompt, resource, SKILL.md), a token budget lock, easy extension.

**Non-Goals:** no install subcommand, no new tool, no per-client text variants.

## Decisions

- **One source.** `src/guide.ts` exports `GUIDE_LINES` (one bullet per line, grouped by topic) and `GUIDE` (joined). A later tool item adds one line there. `SKILL.md` is `renderSkill()`: front matter plus `GUIDE`.
- **SKILL.md is generated and committed** at `skills/groot/SKILL.md`. `bun run gen:skill` writes it. A test fails if the file differs from `renderSkill()`. `prepack` does not generate it, so the file in git is the file in the package.
- **Budget.** `GUIDE_BUDGET = 250` tokens (o200k via `gpt-tokenizer`). The test counts `GUIDE`. The SKILL.md front matter is not counted (it is loaded by the client, not paid on every session).
- **Wiring.** `createServer` passes `instructions: GUIDE`, adds `prompts: {}` and `resources: {}` capabilities, and handles `prompts/list`, `prompts/get`, `resources/list`, `resources/read`. The guide is always the same text, so no per-call work.

## Decisions without the user

- Prompt name `groot_guide`, resource URI `groot://guide` with MIME type `text/markdown`.
- SKILL.md lives at `skills/groot/SKILL.md` in the package (copied by the user to `.claude/skills/groot/SKILL.md`).
- The guide is plain markdown bullets, with no headings, to save tokens.
- The budget test counts only the guide text, not the SKILL.md front matter.
- The pack check is added to `bench/smoke-install.sh` (the existing release check) as a `tar -tzf` listing.
