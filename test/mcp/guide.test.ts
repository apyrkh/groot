import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { encode } from "gpt-tokenizer";
import { GUIDE, GUIDE_BUDGET, renderSkill } from "../../src/guide";

test("the guide stays within the token budget", () => {
  expect(encode(GUIDE).length).toBeLessThanOrEqual(GUIDE_BUDGET);
});

test("the guide names the key tools and arguments", () => {
  for (const word of [
    "outline",
    "symbol_brief",
    "lsp_workspace_symbol",
    "kind",
    "implementation",
    "lsp_rename",
    "lsp_diagnostics",
    "groot_status",
    "limit",
    "offset",
    "snippets",
    "body",
    "enclosing function",
    "file + line + symbol",
    "rg",
  ]) {
    expect(GUIDE).toContain(word);
  }
});

test("SKILL.md matches the guide source (run `bun run gen:skill`)", () => {
  const file = readFileSync(new URL("../../skills/groot/SKILL.md", import.meta.url), "utf8");
  expect(file).toBe(renderSkill());
});
