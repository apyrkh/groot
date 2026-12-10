# Real-world smoke test

A short manual test on real projects, done before a release. The goal is to see that groot works with real project setups (path aliases, monorepos), not to measure tokens. Plan about 20 minutes per repo.

## Pick the repos

- **TypeScript:** a medium or large project that is not groot itself. Best with path aliases, barrel re-exports (`export *`), a monorepo or project references.

## Setup

1. Use the published package (`npx -y @apyrkh/groot@latest --version`), not a local build, unless you test a release candidate.
2. Open the agent (for example Claude Code) in the repo and check `groot --version` in the same repo.
3. Run `groot status`. It shows the language servers groot found for the project and where they come from.

## Tasks

Ask in normal words. Do not name the tools, so you see what the agent picks.

1. "Who calls `<a real function>`?" Check the list against what you know about the code.
2. "Rename `<symbol>` to `<new name>`, dry run first." Check the edits and the text mentions it lists.
3. "What does `<a large file>` contain?" Expect `groot outline`.
4. "Explain `<a class>`." Expect `groot brief` or `groot def`.
5. Make a small edit with a type error, then "check the file". Expect `groot check`.
6. "Where is `<a name>` defined?" with no file given. Expect `groot def` or `groot symbols`.

## Note for each task

- Did the agent choose groot or grep?
- Was the answer right and complete?
- Time of the first call (cold start) and of later calls.
- Any error or confusing output.

## After the session

Exit the agent and check that no language server is left running:

```sh
ps aux | grep -iE "language-server|tsserver|tsgo|groot" | grep -v grep
```

## Result

Write the outcome (repos by kind, not by name; what worked; what failed) in `docs/project-context.md` under the current build order. Turn real bugs into small fixes.
