## ADDED Requirements

### Requirement: Library definitions
When a definition target of `lsp_definition` or `symbol_brief` is not a `file:` URI and the engine can read such URIs, the target SHALL be shown with the engine's short label instead of the URI (for jdtls: the part of a `jdt://contents/` URI before `?`, such as `java.base/java.util/List.class`, or `List.java` when the JDK has its sources attached), and the source line SHALL come from the text the engine returns. Only the targets on the shown page SHALL be read. When the engine cannot read the URI or the read fails, the URI SHALL be shown as now, with no source line. Tool code SHALL NOT know the URI scheme.

#### Scenario: JDK type
- **WHEN** `lsp_definition` is asked for `List` on jdtls
- **THEN** the output is `List → java.base/java.util/List.class:<line>:<col>` (or `List.java` with JDK sources) and the declaration line of `List`

#### Scenario: Engine without the hook
- **WHEN** a TS engine returns a non-file URI
- **THEN** the URI is shown as is, with no source line
