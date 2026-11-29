import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { root } from "./helpers";

// Writes a probe file into a unique folder under src/ so the real biome.json applies.
function lint(subdir: string, code: string) {
  const dir = join(
    root,
    "src",
    subdir,
    `__probe_${process.pid}_${Math.random().toString(36).slice(2)}`,
  );
  mkdirSync(dir, { recursive: true });
  try {
    writeFileSync(join(dir, "probe.ts"), code);
    const res = spawnSync("bunx", ["biome", "lint", dir], { cwd: root, encoding: "utf8" });
    return { status: res.status, out: res.stdout + res.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("lint rules", () => {
  test("node:* import outside the adapter fails", () => {
    const res = lint("", 'import fs from "node:fs";\nexport const a = fs;\n');
    expect(res.status).not.toBe(0);
    expect(res.out).toContain("noRestrictedImports");
  });

  test("bare Node built-in import outside the adapter fails", () => {
    const res = lint("", 'import fs from "fs";\nexport const a = fs;\n');
    expect(res.status).not.toBe(0);
    expect(res.out).toContain("noNodejsModules");
  });

  test("Bun.* outside the adapter fails", () => {
    const res = lint("", "export const v = Bun.version;\n");
    expect(res.status).not.toBe(0);
    expect(res.out).toContain("noRestrictedGlobals");
  });

  test("process outside the adapter fails", () => {
    const res = lint("", "export const v = process.env.HOME;\n");
    expect(res.status).not.toBe(0);
    expect(res.out).toContain("noRestrictedGlobals");
  });

  test("console.log in src fails", () => {
    const res = lint("", 'console.log("x");\n');
    expect(res.status).not.toBe(0);
    expect(res.out).toContain("noConsole");
  });

  test("node:*, Bun.* and process inside the adapter pass", () => {
    const res = lint(
      "runtime",
      'import fs from "node:fs";\nexport const a = [fs, Bun.version, process.pid];\n',
    );
    expect(res.status).toBe(0);
  });
});

describe("MCP SDK import rule", () => {
  const code =
    'import { Server } from "@modelcontextprotocol/sdk/server/index.js";\nexport const a = Server;\n';

  test("MCP SDK import in src/core fails", () => {
    const res = lint("core", code);
    expect(res.status).not.toBe(0);
    expect(res.out).toContain("noRestrictedImports");
  });

  test("MCP SDK import in src/lsp and src/providers fails", () => {
    expect(lint("lsp", code).status).not.toBe(0);
    expect(lint("providers", code).status).not.toBe(0);
  });

  test("MCP SDK import in src/mcp passes", () => {
    expect(lint("mcp", code).status).toBe(0);
  });

  test("node:* import in src/mcp still fails", () => {
    const res = lint("mcp", 'import fs from "node:fs";\nexport const a = fs;\n');
    expect(res.status).not.toBe(0);
  });
});
