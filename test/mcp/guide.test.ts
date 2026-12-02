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
    "lsp_references",
    "who calls",
    "where X is used",
    "body",
    "enclosing function",
    "file + line + symbol",
  ]) {
    expect(GUIDE).toContain(word);
  }
});

test("the guide gives no reason to skip groot", () => {
  expect(GUIDE).not.toContain("tiny repos");
});

test("SKILL.md matches the guide source (run `bun run gen:skill`)", () => {
  const file = readFileSync(new URL("../../skills/groot/SKILL.md", import.meta.url), "utf8");
  expect(file).toBe(renderSkill());
});
