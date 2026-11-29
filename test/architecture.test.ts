import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { root } from "./helpers";

// The core, LSP and provider code must be transport-agnostic and runtime-agnostic.
const FORBIDDEN: { name: string; re: RegExp }[] = [
  { name: "cwd(", re: /\bcwd\s*\(/ },
  { name: "process.", re: /\bprocess\./ },
  { name: "@modelcontextprotocol", re: /@modelcontextprotocol/ },
];
const DIRS = ["src/core", "src/lsp", "src/providers"];

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (e.name.endsWith(".ts")) out.push(p);
  }
  return out;
}

/** Violations as "file: pattern". Comment-only lines are skipped. */
export function scan(dirs: string[]): string[] {
  const hits: string[] = [];
  for (const d of dirs) {
    for (const file of walk(join(root, d))) {
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((line, i) => {
        const code = line.trimStart();
        if (code.startsWith("//") || code.startsWith("*") || code.startsWith("/*")) return;
        for (const f of FORBIDDEN) {
          if (f.re.test(line)) hits.push(`${file.slice(root.length + 1)}:${i + 1}: ${f.name}`);
        }
      });
    }
  }
  return hits;
}

const probeDir = join(root, "src/core/__arch_probe");
afterEach(() => rmSync(probeDir, { recursive: true, force: true }));

describe("architecture scan", () => {
  test("the tree is clean", () => {
    expect(scan(DIRS)).toEqual([]);
  });

  test("a probe file with each forbidden pattern is caught", () => {
    mkdirSync(probeDir, { recursive: true });
    writeFileSync(
      join(probeDir, "bad.ts"),
      [
        "export const a = runtime.cwd();",
        "export const b = process.env.HOME;",
        'import x from "@modelcontextprotocol/sdk";',
      ].join("\n"),
    );
    const hits = scan(DIRS);
    expect(hits).toHaveLength(3);
    expect(hits.some((h) => h.includes("cwd("))).toBe(true);
    expect(hits.some((h) => h.includes("process."))).toBe(true);
    expect(hits.some((h) => h.includes("@modelcontextprotocol"))).toBe(true);
  });
});
