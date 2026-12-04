import { afterEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  lstatSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { createToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { detectRuntime, type Runtime } from "../../src/runtime";
import { allTools } from "../../src/tools";
import { sleep } from "../fake-lsp/helpers";
import { copyFixture } from "../fixture-helpers";
import { expectGolden } from "./golden";

// ts-ls goldens and call patterns: the engine is pinned (tsgo has its own tests).
const base: Runtime = { ...detectRuntime(), writeStderr: () => {} };

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

function setup(name: "single" | "monorepo", wrap?: (rt: Runtime) => Runtime) {
  const fx = copyFixture(name);
  const runtime = wrap ? wrap(base) : base;
  const log = createLogger(runtime, "info");
  const core = createToolCore({
    runtime,
    logger: log,
    providers: [createTsProvider({ logger: log, engine: "ts-ls" })],
    tools: allTools,
  });
  cleanups.push(() => fx.cleanup());
  cleanups.push(() => core.dispose());
  const call = (tool: string, args: Record<string, unknown>) =>
    core.run(tool, args, { root: fx.dir });
  const read = (rel: string) => readFileSync(join(fx.dir, rel), "utf8");
  return { fx, core, call, read };
}

/** Names of temp files a failed rename could leave behind. */
function leftovers(dir: string): string[] {
  return Object.keys(snapshot(dir)).filter((p) => p.includes(".groot-rename-"));
}

/** Every non-hidden file under a dir, for "nothing changed" checks. */
function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string, rel: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(join(d, e.name), r);
      else out[r] = readFileSync(join(d, e.name), "utf8");
    }
  };
  walk(dir, "");
  return out;
}

describe("lsp_rename on the single-package fixture", () => {
  test("rename applies, dryRun does not, follow-up calls see it", async () => {
    const { fx, call, read } = setup("single");
    const before = snapshot(fx.dir);
    const dry = await call("lsp_rename", {
      file: "src/math.ts",
      line: 1,
      symbol: "add",
      newName: "plus",
      dryRun: true,
    });
    expect(dry.isError).toBeUndefined();
    expectGolden("rename-single-dry", dry.text);
    expect(snapshot(fx.dir)).toEqual(before);

    const real = await call("lsp_rename", {
      file: "src/math.ts",
      line: 1,
      symbol: "add",
      newName: "plus",
    });
    expect(real.isError).toBeUndefined();
    expectGolden("rename-single-applied", real.text);
    expect(read("src/math.ts")).toContain("export function plus(");
    expect(read("src/index.ts")).toBe(
      'import { plus } from "./math";\n\nexport const total = plus(1, 2);\n',
    );
    expect(read("src/other.ts")).toContain("import { plus, ZERO }");
    expect(Object.keys(snapshot(fx.dir))).toEqual(Object.keys(before));

    const refs = await call("lsp_references", { file: "src/math.ts", line: 1, symbol: "plus" });
    expect(refs.text).toContain("plus: 4 refs in 2 files");
    const diag = await call("lsp_diagnostics", {
      files: ["src/index.ts", "src/other.ts", "src/math.ts"],
    });
    expectGolden("rename-single-diag", diag.text);
  }, 60_000);

  test("invalid new name, not renameable position, same name, bad input", async () => {
    const { fx, call } = setup("single");
    const before = snapshot(fx.dir);
    const g = async (name: string, args: Record<string, unknown>) => {
      const r = await call("lsp_rename", args);
      expect(r.isError).toBe(true);
      expectGolden(name, r.text);
    };
    await g("rename-invalid-name", {
      file: "src/math.ts",
      line: 1,
      symbol: "add",
      newName: "1bad name!",
    });
    await g("rename-invalid-ident", {
      file: "src/math.ts",
      line: 1,
      symbol: "add",
      newName: "1bad",
    });
    await g("rename-not-renameable", {
      file: "src/math.ts",
      line: 1,
      symbol: "number",
      newName: "x",
    });
    await g("rename-module-path", { file: "src/index.ts", line: 1, symbol: "from", newName: "xx" });
    await g("rename-same-name", { file: "src/math.ts", line: 1, symbol: "add", newName: "add" });
    await g("rename-empty-name", { file: "src/math.ts", line: 1, symbol: "add", newName: "" });
    expect(snapshot(fx.dir)).toEqual(before);
  }, 60_000);

  test("BOM, CRLF, a non-ASCII line and the file mode are kept", async () => {
    const { fx, call } = setup("single");
    const mathPath = join(fx.dir, "src/math.ts");
    const crlf =
      "﻿export function add(a: number, b: number): number {\r\n  return a + b; // é𝒳 add\r\n}\r\n";
    writeFileSync(mathPath, crlf);
    chmodSync(mathPath, 0o754);
    const r = await call("lsp_rename", {
      file: "src/index.ts",
      line: 3,
      symbol: "add",
      newName: "plus",
    });
    expect(r.isError).toBeUndefined();
    const after = readFileSync(mathPath, "utf8");
    expect(after).toBe(crlf.replace("function add", "function plus"));
    expect(after.charCodeAt(0)).toBe(0xfeff);
    expect(statSync(mathPath).mode & 0o777).toBe(0o754);
    expect(readFileSync(join(fx.dir, "src/index.ts"), "utf8")).toContain("plus(1, 2)");
  }, 60_000);
  test("shorthand properties stay valid, an aliased import stays local, a symlink is written through", async () => {
    const { fx, call, read } = setup("single");
    writeFileSync(
      join(fx.dir, "src/obj.ts"),
      'import { add as sum } from "./math";\n\nexport function make() {\n  const label = sum(1, 2);\n  return { label };\n}\nexport const v = make().label;\n',
    );
    symlinkSync("obj.ts", join(fx.dir, "src/obj-link.ts"));
    const short = await call("lsp_rename", {
      file: "src/obj-link.ts",
      line: 4,
      symbol: "label",
      newName: "title",
    });
    expect(short.isError).toBeUndefined();
    expect(read("src/obj.ts")).toContain("return { label: title };");
    expect(lstatSync(join(fx.dir, "src/obj-link.ts")).isSymbolicLink()).toBe(true);
    const alias = await call("lsp_rename", {
      file: "src/obj.ts",
      line: 4,
      symbol: "sum",
      newName: "total",
    });
    expect(alias.isError).toBeUndefined();
    expect(read("src/obj.ts")).toContain('import { add as total } from "./math";');
    expect(read("src/math.ts")).toContain("export function add(");
    const diag = await call("lsp_diagnostics", { files: ["src/obj.ts"] });
    expect(diag.text).toContain("clean");
  }, 60_000);

  test("a comment and a test title keep the old name and are listed", async () => {
    const { fx, call, read } = setup("single");
    writeFileSync(
      join(fx.dir, "src/math.ts"),
      "// add sums two numbers\nexport function add(a: number, b: number): number {\n  return a + b;\n}\n\nexport const ZERO = 0;\n",
    );
    writeFileSync(
      join(fx.dir, "src/math.test.ts"),
      'export const cases = [["add returns the sum", 3]];\n',
    );
    const args = { file: "src/math.ts", line: 2, symbol: "add", newName: "plus" };
    const dry = await call("lsp_rename", { ...args, dryRun: true });
    expect(dry.isError).toBeUndefined();
    expectGolden("rename-leftovers-dry", dry.text);
    const real = await call("lsp_rename", args);
    expect(real.isError).toBeUndefined();
    expectGolden("rename-leftovers", real.text);
    expect(read("src/math.ts")).toStartWith("// add sums two numbers\nexport function plus(");
    expect(read("src/math.test.ts")).toContain('"add returns the sum"');
  }, 60_000);

  test("a named re-export keeps the old name and the output says where", async () => {
    const { fx, call, read } = setup("single");
    writeFileSync(join(fx.dir, "src/barrel.ts"), 'export { add } from "./math";\n');
    writeFileSync(
      join(fx.dir, "src/user.ts"),
      'import { add } from "./barrel";\nexport const u = add(1, 2);\n',
    );
    const r = await call("lsp_rename", {
      file: "src/math.ts",
      line: 1,
      symbol: "add",
      newName: "plus",
    });
    expect(r.isError).toBeUndefined();
    expectGolden("rename-barrel", r.text);
    expect(read("src/barrel.ts")).toBe('export { plus as add } from "./math";\n');
    expect(read("src/user.ts")).toContain("add(1, 2)");
  }, 60_000);

  test("a private name stays private", async () => {
    const { fx, call, read } = setup("single");
    writeFileSync(
      join(fx.dir, "src/counter.ts"),
      "export class C {\n  #count = 0;\n  inc() {\n    return ++this.#count;\n  }\n}\n",
    );
    const bad = await call("lsp_rename", {
      file: "src/counter.ts",
      line: 2,
      column: 3,
      newName: "total",
    });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain('must be a private name like "#total"');
    const ok = await call("lsp_rename", {
      file: "src/counter.ts",
      line: 2,
      column: 3,
      newName: "#total",
    });
    expect(ok.isError).toBeUndefined();
    expect(read("src/counter.ts")).toContain("++this.#total;");
  }, 60_000);
});

describe("lsp_rename across packages", () => {
  test("monorepo rename changes every package and the spec project", async () => {
    const { fx, call, read } = setup("monorepo");
    const dry = await call("lsp_rename", {
      file: "packages/core/src/index.ts",
      line: 1,
      symbol: "computeTotal",
      newName: "sumAll",
      dryRun: true,
    });
    expect(dry.isError).toBeUndefined();
    expectGolden("rename-mono-dry", dry.text);
    const real = await call("lsp_rename", {
      file: "packages/core/src/index.ts",
      line: 1,
      symbol: "computeTotal",
      newName: "sumAll",
    });
    expectGolden("rename-mono-applied", real.text);
    for (const [path, n] of [
      ["packages/core/src/index.ts", 1],
      ["packages/app-a/src/index.ts", 2],
      ["packages/app-b/src/index.ts", 2],
      ["packages/app-b/src/index.test.ts", 2],
    ] as const) {
      const text = read(path);
      expect(text.match(/sumAll/g)?.length).toBe(n);
      expect(text).not.toContain("computeTotal");
    }
    for (const v of Object.values(snapshot(fx.dir))) expect(v).not.toContain("computeTotal");
    const diag = await call("lsp_diagnostics", {
      files: ["packages/app-a/src/index.ts", "packages/app-b/src/index.test.ts"],
    });
    expectGolden("rename-mono-diag", diag.text);
  }, 120_000);
});

describe("lsp_rename safety", () => {
  /**
   * A runtime that runs `hook` once, on the first stat after the edit URIs were parsed. The
   * rename edit is the first to name `src/index.ts`; earlier URIs (the definition, server
   * notices) come before the edit is computed, and the edit check reads the file then.
   */
  function racing(hook: () => void) {
    return (rt: Runtime): Runtime => {
      let armed = false;
      let fired = false;
      return {
        ...rt,
        fromFileUri: (u) => {
          if (u.endsWith("/src/index.ts")) armed = true;
          return rt.fromFileUri(u);
        },
        stat: async (p) => {
          if (armed && !fired) {
            fired = true;
            hook();
          }
          return rt.stat(p);
        },
      };
    };
  }

  test("a concurrent edit aborts the rename with nothing written", async () => {
    let dir = "";
    const edited = "export function add(a: number, b: number): number {\n  return b + a;\n}\n";
    const { fx, call } = setup(
      "single",
      racing(() => writeFileSync(join(dir, "src/math.ts"), edited)),
    );
    dir = fx.dir;
    const before = snapshot(fx.dir);
    const r = await call("lsp_rename", {
      file: "src/math.ts",
      line: 1,
      symbol: "add",
      newName: "plus",
    });
    expect(r.isError).toBe(true);
    expectGolden("rename-concurrent", r.text);
    expect(snapshot(fx.dir)).toEqual({ ...before, "src/math.ts": edited });
    expect(leftovers(fx.dir)).toEqual([]);
  }, 60_000);

  test("a touch with the same content also aborts", async () => {
    let dir = "";
    const { fx, call } = setup(
      "single",
      racing(() => {
        const t = new Date(Date.now() + 5000);
        utimesSync(join(dir, "src/math.ts"), t, t);
      }),
    );
    dir = fx.dir;
    const before = snapshot(fx.dir);
    const r = await call("lsp_rename", {
      file: "src/math.ts",
      line: 1,
      symbol: "add",
      newName: "plus",
    });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("src/math.ts");
    expect(snapshot(fx.dir)).toEqual(before);
  }, 60_000);

  test("a write failure rolls back and leaves no temp file", async () => {
    let renames = 0;
    const { fx, call } = setup("single", (rt) => ({
      ...rt,
      rename: async (from, to) => {
        if (++renames === 2) throw new Error("disk full");
        return rt.rename(from, to);
      },
    }));
    const before = snapshot(fx.dir);
    const r = await call("lsp_rename", {
      file: "src/math.ts",
      line: 1,
      symbol: "add",
      newName: "plus",
    });
    expect(r.isError).toBe(true);
    expectGolden("rename-write-failure", r.text);
    expect(renames).toBeGreaterThanOrEqual(2);
    expect(snapshot(fx.dir)).toEqual(before);
    expect(leftovers(fx.dir)).toEqual([]);
  }, 60_000);

  test("a cancel during the write phase finishes every file and reports them", async () => {
    const ac = new AbortController();
    const lines: string[] = [];
    let renames = 0;
    const { fx, core, read } = setup("single", (rt) => ({
      ...rt,
      writeStderr: (t) => void lines.push(t),
      rename: async (from, to) => {
        if (++renames === 1) ac.abort(); // cancel arrives while the first file is replaced
        return rt.rename(from, to);
      },
    }));
    const r = await core.run(
      "lsp_rename",
      { file: "src/math.ts", line: 1, symbol: "add", newName: "plus" },
      { root: fx.dir, signal: ac.signal },
    );
    expect(r.isError).toBeUndefined();
    expect(r.text).toContain("(applied)");
    expect(r.text).toContain("cancel arrived during the write");
    expect(renames).toBeGreaterThanOrEqual(2);
    const changed = Object.entries(snapshot(fx.dir)).filter(([, t]) => t.includes("plus"));
    expect(changed.length).toBe(renames);
    expect(read("src/math.ts")).toContain("plus");
    const log = lines.find((l) => l.includes("cancelled during the write")) ?? "";
    expect(log).toContain("src/math.ts");
    expect(log).not.toContain(fx.dir);
    expect(leftovers(fx.dir)).toEqual([]);
  }, 60_000);

  test("a cancel just before the write phase writes nothing", async () => {
    const ac = new AbortController();
    let calls = 0;
    let abortAt = 0;
    let writes = 0;
    const { fx, core } = setup("single", (rt) => ({
      ...rt,
      realpath: async (p) => {
        if (++calls === abortAt) ac.abort();
        return rt.realpath(p);
      },
      writeFile: async (p, t, m) => {
        writes++;
        return rt.writeFile(p, t, m);
      },
    }));
    const args = { file: "src/math.ts", line: 1, symbol: "add", newName: "plus" };
    // Warm dry runs count the realpath calls of one rename. The last one is in the edit
    // parse, after the server answered; only the plan runs between it and the write.
    await core.run("lsp_rename", { ...args, dryRun: true }, { root: fx.dir });
    calls = 0;
    await core.run("lsp_rename", { ...args, dryRun: true }, { root: fx.dir });
    const perRun = calls;
    expect(perRun).toBeGreaterThan(0);
    calls = 0;
    abortAt = perRun;
    const before = snapshot(fx.dir);
    const r = await core.run("lsp_rename", args, { root: fx.dir, signal: ac.signal });
    expect(r).toEqual({ text: "cancelled", isError: true });
    expect(ac.signal.aborted).toBe(true);
    await sleep(500); // the cancelled run goes on in the background up to the write phase
    expect(calls).toBe(perRun);
    expect(writes).toBe(0);
    expect(snapshot(fx.dir)).toEqual(before);
    expect(leftovers(fx.dir)).toEqual([]);
  }, 60_000);
});

describe("lsp_move_file on the single-package fixture (ts-ls)", () => {
  test("a move to a new folder updates both importers; diagnostics stay clean", async () => {
    const { fx, call, read } = setup("single");
    const r = await call("lsp_move_file", { file: "src/math.ts", newPath: "src/lib/math.ts" });
    expect(r.isError).toBeUndefined();
    expectGolden("move-ts-single", r.text);
    expect(read("src/index.ts")).toContain('from "./lib/math"');
    expect(read("src/other.ts")).toContain('from "./lib/math"');
    expect(read("src/lib/math.ts")).toContain("export function add");
    expect(leftovers(fx.dir)).toEqual([]);
    const d = await call("lsp_diagnostics", { files: ["src/index.ts", "src/other.ts"] });
    expect(d.text).toBe("clean: src/index.ts, src/other.ts");
  }, 60_000);
});

describe("new errors after an edit (ts-ls)", () => {
  test("a rename lists only new errors; an old error is not repeated", async () => {
    const { fx, call } = setup("single");
    writeFileSync(
      join(fx.dir, "src/index.ts"),
      'import { add } from "./math";\n\nexport const total = add(1, 2);\nexport const bad: number = "x";\n',
    );
    const clean = await call("lsp_rename", {
      file: "src/math.ts",
      line: 1,
      symbol: "add",
      newName: "plus",
    });
    expect(clean.text).toEndWith("\nno new errors in 3 changed files");

    const clash = await call("lsp_rename", {
      file: "src/math.ts",
      line: 1,
      symbol: "plus",
      newName: "ZERO",
    });
    expectGolden("rename-new-errors", clash.text);
  }, 60_000);

  test("a move compares the moved file with its old path", async () => {
    const { fx, call } = setup("single");
    writeFileSync(
      join(fx.dir, "src/math.ts"),
      'export function add(a: number, b: number): number {\n  return a + b;\n}\n\nexport const ZERO = 0;\nexport const bad: number = "x";\n',
    );
    const r = await call("lsp_move_file", { file: "src/math.ts", newPath: "src/lib/math.ts" });
    expect(r.isError).toBeUndefined();
    expect(r.text).toEndWith("\nno new errors in 3 changed files");
  }, 60_000);
});
