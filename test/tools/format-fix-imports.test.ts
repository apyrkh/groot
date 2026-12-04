import { describe, test } from "bun:test";
import { type FixImportsFile, formatFixImports } from "../../src/tools/format/fix-imports";
import { expectGolden } from "./golden";

const empty: FixImportsFile = { path: "", added: [], removed: [], ambiguous: [], notes: [] };
const diag = (level: 1 | 2, line: number, column: number, code: string, message: string) => ({
  level,
  line,
  column,
  code,
  message,
});
const mods = (n: number) => Array.from({ length: n }, (_, i) => `./m${i + 1}`);

describe("fix imports formatter", () => {
  test("applied: added, removed, several candidates, errors left", () => {
    expectGolden(
      "fmt-fix-imports-applied",
      formatFixImports({
        applied: true,
        files: [
          {
            ...empty,
            path: "src/props.ts",
            added: [{ name: "validateProps", module: "./propsValidation" }],
            removed: ["capitalize", "makeMap"],
          },
          {
            ...empty,
            path: "src/propsValidation.ts",
            added: [
              { name: "Data", module: "./component" },
              { name: "PropOptions", module: "./props" },
            ],
            ambiguous: [
              { name: "toRaw", line: 32, modules: ["@vue/reactivity", "@vue/runtime-dom"] },
              { name: "warn", line: 86, modules: ["./warning", ...mods(9)] },
            ],
          },
        ],
        errors: {
          state: "checked",
          files: 2,
          items: [
            {
              path: "src/propsValidation.ts",
              item: diag(1, 86, 5, "TS2304", "Cannot find name 'warn'."),
            },
            {
              path: "src/propsValidation.ts",
              item: diag(1, 32, 10, "TS2304", "Cannot find name 'toRaw'."),
            },
          ],
        },
      }),
    );
  });

  test("dry run, caps, notes, nothing to do", () => {
    expectGolden(
      "fmt-fix-imports-dry",
      formatFixImports({
        applied: false,
        files: [
          {
            ...empty,
            path: "a.ts",
            added: [{ name: "x", module: "./x" }],
            removed: ["y"],
            ambiguous: Array.from({ length: 22 }, (_, i) => ({
              name: `n${i}`,
              line: i + 1,
              modules: mods(5),
            })),
          },
          { ...empty, path: "b.ts" },
          { ...empty, path: "c.py", notes: ["basedpyright does not remove unused imports"] },
          { ...empty, path: "D.java", notes: ["import fixes are not supported for Java files"] },
        ],
        notes: ["(the server was still warming up)"],
      }),
    );
  });
});
