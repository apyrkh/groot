## MODIFIED Requirements

### Requirement: README for v0.2
The README SHALL document all nine tools, Python setup, the tsgo engine, the tool-output benchmark table labeled as tool output (not whole agent tasks), and the guide and SKILL.md. It SHALL lead with the refactor results measured in the A/B rerun, SHALL NOT claim savings on small lookups, and SHALL link to `docs/BENCHMARKS.md` for numbers and caveats.

#### Scenario: Tool list
- **WHEN** a user reads the README
- **THEN** each of the nine tools is listed

#### Scenario: Claims
- **WHEN** a user reads the README lead
- **THEN** every number in it appears in `docs/BENCHMARKS.md`, and token savings of tool output are not presented as savings on whole tasks
