## ADDED Requirements

### Requirement: Values that only hold a type
For an implementation target that is a value with a type annotation on its line (`name: <type> =`), the TS provider SHALL say that it is no implementation of the asked name when the name stands in the annotation only inside another type: in `[]` (`Tool[]`, `readonly Tool[]`), in type arguments (`Record<string, Tool>`, except `Readonly<Tool>` and `Required<Tool>`), in the round brackets of a function type, or in curly brackets. The name itself, with type arguments or a namespace, and as a part of a union or an intersection, also in round brackets of its own (`(Tool & X) | null`), is an implementation. An array literal without an annotation of the name itself SHALL be no implementation, except in a function whose return type is the name itself.

#### Scenario: Annotations
- **WHEN** targets are the values of `const a: Tool = {`, `const b: Tool | null = {`, `const c: Tool[] = [`, `const d: Record<string, Tool> = {`, `const e: (t: Tool) => void = () => {` and `return [`
- **THEN** the first two are implementations of `Tool`, the others are not
