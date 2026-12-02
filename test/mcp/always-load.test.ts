import { expect, test } from "bun:test";
import { toolList } from "../../src/mcp/server";
import { allTools } from "../../src/tools";

test("only lsp_rename and lsp_references ask to be loaded upfront", () => {
  const marked = toolList(allTools)
    .filter((t) => "_meta" in t && t._meta?.["anthropic/alwaysLoad"] === true)
    .map((t) => t.name)
    .sort();
  expect(marked).toEqual(["lsp_references", "lsp_rename"]);
  for (const t of toolList(allTools)) {
    if (!marked.includes(t.name)) expect("_meta" in t).toBe(false);
  }
});
