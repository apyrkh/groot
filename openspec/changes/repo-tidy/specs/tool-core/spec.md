# Spec Delta

## ADDED Requirements

### Requirement: Operation names
The operations of the core SHALL have the names of the commands: `def`, `refs`, `hover`, `brief`, `outline`, `symbols`, `check`, `rename`, `mv` and `status`. `impl` is the operation `def` with a kind; `at` and `grep` use `outline`.

#### Scenario: No old names
- **WHEN** the tests run
- **THEN** a test fails when a file in `src/` holds `lsp_`, `symbol_brief` or `groot_status`
