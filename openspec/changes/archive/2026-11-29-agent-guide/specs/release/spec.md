## ADDED Requirements

### Requirement: SKILL.md in the package
The package SHALL include `skills/groot/SKILL.md`, equal to the rendered guide with skill front matter. The README SHALL say in one short block how to copy it to `.claude/skills/groot/SKILL.md` for Claude Code, and in one line that other clients can use the `groot_guide` prompt or the `groot://guide` resource.

#### Scenario: Pack includes the skill
- **WHEN** `npm pack` runs
- **THEN** the tarball lists `skills/groot/SKILL.md`
