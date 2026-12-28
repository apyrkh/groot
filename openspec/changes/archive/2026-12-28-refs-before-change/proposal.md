# Proposal

## Why

groot helps agents avoid mistakes in code. A common mistake is to change or delete a function without knowing who uses it. The instructions block lists `refs`, but it does not say when to run it.

## What Changes

- The block gets one rule line, between the idea line and `Commands:`: before you change or delete a function, run `groot refs <name>` and `groot refs <name> --tests`.
- The size limit of the block goes from 620 to 660 tokens. The block was at 620, and the rule needs about 35.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `agent-guide`: "One instructions source", "Block shape" and "Block budget".

## Impact

`src/guide.ts`, its test, and the copies of the block: `skills/groot/shell-instructions.md`, README, CLAUDE.md. No command changes.
