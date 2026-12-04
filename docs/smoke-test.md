# Real-world smoke test

A short manual test on real projects, done before a release. The goal is to see that groot works with real project setups (path aliases, monorepos, venvs), not to measure tokens. Plan about 20 minutes per repo.

## Pick the repos

- **TypeScript:** a medium or large project that is not groot itself. Best with path aliases, barrel re-exports (`export *`), a monorepo or project references.
- **Python:** a project with a virtualenv and installed packages, ideally with `pyproject.toml`. Install `basedpyright` into its venv first (see the README).
- **Java (optional):** a Maven or Gradle project, opened at its build root, with jdtls and a JDK set up (see the README).

## Setup

1. Use the published package (`npx -y groot-mcp@latest`), not a local build, unless you test a release candidate.
2. Open the agent (for example Claude Code) in the repo and check that groot is connected (`/mcp` in Claude Code). The server lists two tools, `groot` and `groot_status`. For the shell command, check `groot --version` in the same repo.
3. Ask the agent to call `groot_status`. It shows the running servers: root, readiness, memory and open files. Java shows `importing` during the first import.

## Tasks

Ask in normal words. Do not name the tools, so you see what the agent picks.

1. "Who calls `<a real function>`?" Check the list against what you know about the code.
2. "Rename `<symbol>` to `<new name>`, dry run first." Check the edits and the text mentions it lists.
3. "What does `<a large file>` contain?" Expect `groot outline` (in a shell, or as the `command` of the `groot` tool).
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
ps aux | grep -iE "language-server|pyright|tsserver|jdtls|groot" | grep -v grep
```

## Result

Write the outcome (repos by kind, not by name; what worked; what failed) in `docs/project-context.md` under the current build order. Turn real bugs into small fixes.
