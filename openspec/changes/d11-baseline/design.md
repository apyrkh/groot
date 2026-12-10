## Context

The plan for D11 is the owner's (2026-12-10). This change is its items 1 and 2. The reference logic of the scan is in scratch Python scripts (outside the repo; they sit next to private data and are temporary). The TS script `bench/usage-scan.ts` (723 lines, with `test/bench/usage-scan.test.ts`) already has: a command splitter (`splitCommand`), classifiers (`grootShellCommands`, `shellSearchPatterns`, `shellCodeRead`, `checkKinds`, `shellTouchesTsJs`), a line processor (`processLine`) that pairs tool_use with tool_result in a `pending` map, and a printer (`formatStats`). The scratch scripts differ in two ways that matter: they read whole threads in order (needed for "next 1-3 calls"), and they strip heredoc bodies before splitting.

## Decisions

### 1. Per-thread call log, follow-ups computed at the end of a file

`processLine` is a stream: it sees one call, then its result. Follow-ups need the next calls. So `processLine` also appends a small record to a per-file list: kind (groot command, Read tool, shell read, shell search, other), the groot command name, the file names of TS/JS reads (kept only in memory), the names and places of a "several matches" list (in memory), the call time, and the result time. At the end of a transcript file (`scanProject`, one file at a time), a pure function `followUps(records)` walks the list and adds counts to `Stats`. Records are dropped after the file. Nothing with a path or a name reaches the output.

A thread is one transcript file: the main session file, or one subagent file. Subagent calls are in their own files, so "the same agent" is the file.

### 2. Share of navigation

Three pairs, each a groot count against an old-way count, per UTC day and in total:

- read-like: groot `def`, `outline`, `at` against Read tool calls on TS/JS files plus shell `cat`, `sed -n`, `head`, `tail` on TS/JS files;
- search-like: groot `grep`, `refs`, `symbols` against shell `rg`, `grep` (the searches the current classifier counts);
- check-like: `groot check` against `tsc` and typecheck scripts (`checkKinds` already knows them).

Share = groot / (groot + old way). The total share sums the three pairs. Reference figures of the scratch scan: total 11%, read-like 16%, search-like 5%, check-like 32%. The scan prints each pair as counts and as a percentage.

### 3. Lists and what follows

The detector is the text `N match(es) for "<name>"; … run one:` in a groot result (also the "at least N" form). The suggested commands are the `groot …` lines under it. For each list, look at the next 3 records of the same thread:

- **ran a suggested command:** a groot command that has the list's name and a place (a `/` or `:<line>`);
- else **read or searched by hand:** a read of a file named in the list, or a search that has the name;
- else **nothing related.**

### 4. Same-file read after a groot call

For each groot call that names a file (an argument, or a file in the result text for `def` and `refs`), a Read, `cat` or `sed -n` of the same file in the next 3 records counts once for that command. "Same file" is the path without `./` and `../` prefixes, equal, or one ends with the other.

### 5. Duration

For a Bash call whose segments are all groot commands (output filters allowed), duration is the result time minus the call time. It includes transcript write delay, so it is printed as "estimate". Median and p90.

### 6. Heredoc

`splitCommand` strips heredoc bodies before splitting, as the scratch parser does. Without it, a groot command quoted inside a heredoc would be counted.

### 7. Project filter

Folder names are the path with `/` and `.` turned into `-`. The repository folder will be renamed from `groot-mcp` to `groot`. The filters `groot` and `groot-mcp` select a folder whose name ENDS with `-groot` or `-groot-mcp`. So an unrelated folder such as `…-groot-foo` is not selected. Worktree and scratchpad folders are not selected: the existing code has no rule for them. Any other filter stays a plain substring.

### 8. Baseline

The counts in the docs are from the scratch scan of 2026-12-10. The rescan (the last D11 item) compares with the TS script. So task 1.9 runs the TS script once on the same period (local, nothing copied into the repo), and the docs state each number that differs by more than a rounding step, and which script made it. If none differ, the docs say so.

### 9. Docs: how the locked-decision edits are written

The §1 rows that name MCP are not rewritten as done. Each keeps its text and gets a sentence in the form `mcp-sync` used, "changed by `shell-only`, 2026-12-10; before: …", worded as planned ("from `shell-only`"), because the MCP server is still in 0.8.1. `shell-only` rewrites them as done. The meaning of each edit:

- **Positioning:** "Client-agnostic MCP" becomes "a shell command for agents, tested first on Claude Code". The §0 bullet "Works with any MCP client" goes; "Small, stable tool surface" becomes "small command surface".
- **`rename`:** "The same over MCP, through the one `groot` tool" is dropped.
- **Output:** "(over MCP: the client's root)" is dropped.
- **Scope from D9:** "the MCP server takes the same command lines through one tool" is dropped: the shell is the only way to send the command line.
- **Logging:** "`stderr` only. `stdout` is reserved for MCP JSON-RPC" becomes "`stderr` for logs; `stdout` is the answer".
- **§0 and A3:** the one-liner and the architecture sketch show the shell command on top.
- **New row, Package:** `@apyrkh/groot`, repo `apyrkh/groot`, command `groot` (owner, 2026-12-10).
- **Symbol addressing:** "groot never picks among several matches" gets one exception: when the matches are exactly one top-level declaration and the rest are only members (properties, methods), groot answers with the declaration and notes the members with their ready commands. Two top-level matches stay a list. Evidence: agents chose the declaration 14 of 14 times. Decided by the owner on 2026-12-10; built by `trust-fixes` (`declaration-first`).

### 10. Part B

Part B is the roadmap after v0.7. D10 built its steps 1-6. Part B gets a short block at its top: D11 (2026-12-10) replaces the order that is left. "Still open" 1 (the usage day and the rescan) is marked done by the scan of 2026-12-10 and continues as the D11 rescan. "Candidates" and "Not planned now" stay. Nothing else in Part B is rewritten.

## Decisions without the user

- **The project filter matches a folder name that ends with `-groot` or `-groot-mcp`** (owner's change to the proposal). Both keys, no unrelated folder, no worktree folders.
- **Same-file read counts two places:** a later part of the same Bash call, and the next 1-3 tool calls. The scratch scan did the same, and its 53% after `outline` needs both.
- **Search-like old way ignores searches aimed at docs or data** (by extension, a glob, or a `docs`, `.claude` or `node_modules` folder), as the scratch scan did. The scratch scan also skipped some folders of its own project by name; the TS script has no such list, so its search-like count can differ by a few units.
- **A `groot` path ending, `do`/`then` words and `\`-newline** are read by the command parser, as in the scratch parser.
- **The code is in two files:** `bench/usage-scan-calls.ts` holds the pure follow-up, share and duration functions.
- **A thread is one transcript file.** The brief does not define "the next tool calls". Subagent calls live in their own files.
- **Same-file read counts a groot call that names a file** (argument or result text). The brief says "per command" only.
- **The §1 edits are planned text, not done text.** The brief says "plan the edits". Each row stays true for 0.8.1 until `shell-only` ships.
- **The docs use the scratch counts** (the owner's figures) and state any difference found by the TS script (decision 8).
- **Spec delta in `benchmark`.** There is no spec for the usage scan; the nearest capability is `benchmark`.
- **UTC day** for "per day".

## Risks

- `bench/usage-scan.ts` is 723 lines. New logic goes in pure functions (`followUps`, share, durations), each with a unit test. If the file passes about 1,100 lines, move the new functions to a second file in `bench/`.
- `spikes/s17-read-classify.ts` imports from the scan: keep the exported names stable.
- "Several matches" outcomes: the TS rule for "by hand" needs a read of a file named in the list or a search for the name. The scratch scan counted any fallback, so the two numbers differ (see D10 item 8 in the docs).
