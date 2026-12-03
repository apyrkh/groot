import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { encode } from "gpt-tokenizer";
import {
  GUIDE,
  GUIDE_BUDGET,
  INSTRUCTION_LINES,
  INSTRUCTIONS_BUDGET,
  INSTRUCTIONS_HEADER,
  renderInstructions,
  renderSkill,
} from "../../src/guide";
import { allTools } from "../../src/tools";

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
    "lsp_move_file",
    "lsp_fix_imports",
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

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

test("agent-instructions.md matches the source (run `bun run gen:skill`)", () => {
  expect(read("../../skills/groot/agent-instructions.md")).toBe(renderInstructions());
});

test("README holds the instructions block verbatim", () => {
  expect(read("../../README.md")).toContain(renderInstructions());
});

test("CLAUDE.md holds the instructions block verbatim (copy skills/groot/agent-instructions.md)", () => {
  expect(read("../../CLAUDE.md")).toContain(renderInstructions());
});

test("the instructions block starts with its header and has one line per rule", () => {
  const lines = renderInstructions().trimEnd().split("\n");
  expect(lines[0]).toBe(INSTRUCTIONS_HEADER);
  expect(lines.filter((l) => l.startsWith("- "))).toHaveLength(INSTRUCTION_LINES.length);
});

test("the instructions block stays within 150 tokens", () => {
  expect(encode(renderInstructions()).length).toBeLessThanOrEqual(INSTRUCTIONS_BUDGET);
});

test("every tool the instructions block names is real and in the guide", () => {
  const names = new Set(allTools.map((t) => t.name));
  const used = [...renderInstructions().matchAll(/`([a-z_]+)`/g)].map((m) => m[1] as string);
  for (const n of used.filter((u) => u !== "body")) {
    expect(names.has(n)).toBe(true);
    expect(GUIDE).toContain(n);
  }
});

test("each instruction rule starts with its tool name and case", () => {
  const starts = [
    "`lsp_references`: who calls",
    "`lsp_rename`: rename",
    "`lsp_move_file`: move",
    "`lsp_fix_imports`: fix imports",
    "`lsp_definition` with `body: true`",
    "`outline`",
    "`lsp_diagnostics`",
  ];
  for (const [i, start] of starts.entries()) {
    expect(INSTRUCTION_LINES[i]?.startsWith(start)).toBe(true);
  }
  expect(INSTRUCTION_LINES).toHaveLength(starts.length);
});

test("no instruction rule holds a negation", () => {
  for (const l of INSTRUCTION_LINES) {
    expect(l).not.toContain("not `");
    expect(l).not.toContain(", not ");
  }
});
