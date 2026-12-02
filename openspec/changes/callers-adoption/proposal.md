## Why

In the `ab-rerun` (arm `plain+groot+instr`), `mockito-mock-answer` and `click-invoke-callers` used `lsp_references` in only 1 of 5 runs each. D5 item 6 left this open. This change reads the 10 saved transcripts ($0, no new run) and decides if there is a fix. D6 item 1.

## Evidence

Source: `bench/ab/runs/rerun/<task>.plain+groot+instr.rN/stream.jsonl` (git-ignored, in the main checkout). In all 10 runs the `init` event lists the 9 groot tools and the `groot` server as `connected`. The agents saw the tools. The `thinking` blocks are empty in the stream, so no run states why it chose `grep`, except click r2.

`click-invoke-callers` (grep-only runs finish in 3 turns, $0.044-0.052):
- r1, r3, r4, r5: first call is `grep -rn "\.invoke(" src/click`, then 1-2 `sed`/`awk` reads for the enclosing names. No groot call, no error. r4 fails the check ("extra name: pass_obj", an agent mistake).
- r2: grep first, then `lsp_references` with `file: core.py, line: 1, symbol: "invoke"`. Error: `symbol "invoke" not found on line 1 (searched +-3 lines)`. The agent had no line number (the task gives only a name), guessed line 1, and went back to grep. Its final text says so: "Its first call failed because I gave it a line with no `invoke` on it, and I didn't retry." 6 turns, $0.069 (the most expensive click run). Pass.

`mockito-mock-answer` (all 5 pass; 5-8 turns, $0.106-0.147):
- r1, r3, r4, r5: first call is a multi-line `grep -rnE "\bmock\(..."`, then more greps and one script (perl/python) to parse multi-line calls. No groot call, no error.
- r2: first call greps for the overload in `Mockito.java`, then `lsp_references` on line 2300, `symbol: "mock"`. It returned 116 refs in 23 files. The agent kept 16 classes, saw that it missed `ThreadLocalTest`, and then ran 4 more greps. Most expensive run: 8 turns, $0.147. So the one groot call did not save work here.

## Cause

Not clear. Two weak signals, neither is a guide gap:
- 8 of 10 runs never tried groot and give no reason. The task names a symbol without a file or line, and one `grep` is a fast first move. The guide already says "no file: `lsp_workspace_symbol`" and "who calls X: `lsp_references`", and the agents ignored it.
- The only visible failure (click r2) is the agent guessing a line. That is an argument slip, not a missing rule.

grep was good enough on both tasks: all runs passed except one agent mistake, at $0.04-0.15. The one mockito run that used `lsp_references` was the costliest.

## What Changes

No fix. No change to `src/guide.ts`, `skills/groot/agent-instructions.md`, or any tool.

Rejected, with reason:
- A guide line like "if you have no line, call `lsp_workspace_symbol` first": already there; 1 of 10 runs hit it; it would use guide budget (250 tokens) for a single sample.
- Make the "symbol not found on line N" error suggest `lsp_workspace_symbol`: it is a tool change, not guide or instructions, and out of scope here. Left for the user to decide.
- Per-task or per-language hints (Java overloads, Python `invoke`): forbidden (no gap lists), and speculative.

## Capabilities

### New Capabilities

### Modified Capabilities

## Impact

Docs only: `docs/project-context.md` D6 item 1 and `docs/BENCHMARKS.md` get a short result note when the change is archived. No code, no spec change.
