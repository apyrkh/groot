import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { root } from "./helpers";

test("console methods that print to stdout go to stderr after the redirect", () => {
  const code = `
    import { detectRuntime } from "./src/runtime";
    import { redirectConsoleToStderr } from "./src/stdio-guard";
    redirectConsoleToStderr(detectRuntime().createStderrConsole());
    console.log("L"); console.info("I"); console.debug("D");
    console.dir("R"); console.table(["T"]); console.count("C");
    console.group("G"); console.groupEnd(); console.time("M"); console.timeEnd("M");
  `;
  const res = spawnSync("bun", ["-e", code], { cwd: root, encoding: "utf8" });
  expect(res.stdout).toBe("");
  expect(res.stderr).toContain("L");
  expect(res.stderr).toContain("I");
  expect(res.stderr).toContain("D");
  for (const s of ["R", "T", "C: 1", "G", "M:"]) expect(res.stderr).toContain(s);
});
