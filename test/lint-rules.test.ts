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
