// What an answer may miss, with the fake server: each reason gives its note, in one order.
import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createToolCore, type ToolSpec } from "../../src/core/tool-core";
import type { Engine, EngineSetup } from "../../src/providers/types";
import type { Runtime } from "../../src/runtime";
import { runShell } from "../../src/shell/shell";
import { allTools } from "../../src/tools";
import { makeEnv } from "../fake-lsp/helpers";
import { createFakeProvider, type FakeOptions } from "../fake-lsp/provider";
import type { Scenario } from "../fake-lsp/server";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

function setup(
  scenario: Scenario,
  files: Record<string, string>,
  opts: FakeOptions = {},
  tools: ToolSpec[] = [],
  wrap: (r: Runtime) => Runtime = (r) => r,
) {
  const env = makeEnv({ diagnosticsMs: 0, kinds: true, ...scenario }, { quietMs: 50, ...opts });
  cleanups.push(() => env.cleanup());
  for (const [rel, text] of Object.entries(files)) env.file(rel, text);
  const core = createToolCore({
    runtime: wrap(env.runtime),
    logger: env.logger,
    providers: [env.provider],
    tools: [...allTools, ...tools],
  });
  cleanups.push(() => core.dispose());
  const call = (tool: string, args: Record<string, unknown>) =>
    core.run(tool, args, { root: env.root });
  return { env, core, call };
}

const AT = { file: "a.fake", line: 1, symbol: "one" };
const READING = [
  ["refs", "lsp_references", {}],
  ["brief", "symbol_brief", {}],
  ["impl", "lsp_definition", { kind: "implementation" }],
] as const;

describe("notes of an incomplete answer", () => {
  test("105 more projects use the name: the same lines for refs, brief and impl", async () => {
    const files: Record<string, string> = { "a.fake": "one two\n" };
    for (let i = 100; i < 205; i++) {
      files[`p${i}/proj.json`] = "{}";
      files[`p${i}/x.fake`] = "one\n";
    }
    for (const [, tool, args] of READING) {
      const { call } = setup({}, files);
      const res = await call(tool, { ...AT, ...args });
      expect(res.text.split("\n").slice(-6)).toEqual([
        ...[200, 201, 202, 203, 204].map((i) => `not searched: p${i}/x.fake — 1 mention`),
        "(search these files as text)",
      ]);
    }
  });

  test("the scan limit", async () => {
    const many = Array.from({ length: 50_001 }, (_, i) => ({
      name: `f${i}.fake`,
      isDirectory: false,
      isFile: true,
    }));
    for (const [, tool, args] of READING) {
      const { call } = setup({}, { "a.fake": "one two\n", "many/x.fake": "" }, {}, [], (r) => ({
        ...r,
        readdir: async (path) => (path.endsWith("/many") ? many : r.readdir(path)),
      }));
      const res = await call(tool, { ...AT, ...args });
      expect(res.text.split("\n").at(-1)).toBe(
        "(the scan stopped after 50,000 files; uses in the rest may be missing)",
      );
    }
  });

  test("a definition request that fails is not 'no definition'", async () => {
    const { call } = setup({ definitionError: true }, { "a.fake": "one two\none\n" });
    const note =
      "(the language server gave no answer for the definition; the answer may be incomplete)";
    const refs = await call("lsp_references", AT);
    expect(refs.text.split("\n")[0]).toBe("one: 2 refs in 1 file");
    expect(refs.text.split("\n").at(-1)).toBe(note);
    const brief = await call("symbol_brief", AT);
    expect(brief.text).not.toContain("no definition found");
    expect(brief.text.split("\n").at(-1)).toBe(note);
  });

  test("the request for the main checkout's copy fails", async () => {
    const { env, call } = setup(
      { referencesErrorIn: "main/" },
      { "a.fake": "one two\none\n", "main/a.fake": "one two\n" },
    );
    const res = await call("lsp_references", { ...AT, twin: join(env.root, "main/a.fake") });
    expect(res.text.split("\n").at(-1)).toBe(
      "(the language server gave no answer for the main checkout; the answer may be incomplete)",
    );
  });

  test("impl: the references request that leads to other names fails", async () => {
    const { call } = setup(
      { referencesErrorIn: "a.fake" },
      { "a.fake": "one two\n", "p/proj.json": "{}", "p/x.fake": "other\n" },
    );
    const res = await call("lsp_definition", { ...AT, kind: "implementation" });
    expect(res.text.split("\n").at(-1)).toBe(
      "(the language server gave no answer for the references; the answer may be incomplete)",
    );
  });

  test("a server that never answers the readiness pull: the answer has no note", async () => {
    const { call } = setup(
      { diag: { mode: "pull" }, pullDelayMs: 600_000 },
      { "a.fake": "one two\none\n" },
      { readiness: "pull-diagnostics", capMs: 200 },
    );
    const res = await call("lsp_references", AT);
    expect(res.isError).toBeUndefined();
    expect(res.text).not.toContain("(");
    const dry = await call("lsp_rename", { ...AT, newName: "x" });
    expect(dry.text).not.toContain("still loading");
  });
});

describe("a name lookup while the server is loading", () => {
  const start = (names: string[]) => {
    const { env, core } = setup(
      {
        progress: [{ beginMs: 0, endMs: null }],
        workspaceSymbol: names.map((name) => ({ name, kind: 12, line: 0 })),
      },
      { "a.fake": "foo two\n" },
      { capMs: 200 },
    );
    return (...argv: string[]) =>
      runShell(
        {
          core,
          cwd: env.root,
          version: "0",
          exists: async () => true,
          readText: async () => "foo two\n",
          realpath: async (p) => p,
        },
        argv,
      );
  };

  test("no match: the error says why", async () => {
    expect(await start(["other"])("def", "foo")).toEqual({
      stdout: "",
      stderr:
        'no symbol named "foo" yet: the language server was still loading after 0.2 s; try: groot grep foo',
      code: 1,
    });
  });

  test("a name in a file: its match is listed, and none is not 'no declaration'", async () => {
    const found = await start(["foo"])("rename", "foo", "bar", "a.fake");
    expect(found).toMatchObject({ code: 2, stderr: "" });
    expect(found.stdout).toStartWith('at least 1 match for "foo"; the search was cut');
    const none = await start(["other"])("rename", "foo", "bar", "a.fake");
    expect(none).toMatchObject({ code: 1, stdout: "" });
    expect(none.stderr).toStartWith('no symbol named "foo" yet: the language server was still');
  });

  test("one match is listed, and no command runs from it", async () => {
    const sh = start(["foo"]);
    for (const argv of [
      ["def", "foo"],
      ["rename", "foo", "bar"],
    ]) {
      const out = await sh(...argv);
      expect(out.code).toBe(2);
      expect(out.stdout).toStartWith('at least 1 match for "foo"; the search was cut');
    }
  });
});

describe("the engine is switched during a call", () => {
  const refusing = (): Engine => {
    const plain = createFakeProvider({ diagnosticsMs: 0, kinds: true });
    return {
      id: "first",
      name: "first-engine",
      prepare: async (ctx) => ({
        ...((await (await plain.engines(ctx))[0]?.prepare(ctx)) as EngineSetup),
        onNotification: (method) => (method === "fake/refuse" ? "an old option" : undefined),
      }),
    };
  };
  /** Runs `body` as a tool on the switching engine; the answer is `<run>:<engine>`. */
  function switching(
    body: (io: {
      run: number;
      refuse(): Promise<unknown>;
      ctx: Parameters<ToolSpec["run"]>[0];
      root: string;
    }) => Promise<void>,
  ) {
    let runs = 0;
    const tool: ToolSpec = {
      name: "switching",
      args: [],
      run: async (ctx) => {
        const run = ++runs;
        const { handle } = await ctx.server("a.fake");
        const refuse = () => handle.request("fake/notify", { method: "fake/refuse" });
        const engine = handle.engineName;
        await body({ run, refuse, ctx, root: ctx.root });
        return { text: `${run}:${engine}` };
      },
    };
    return setup({}, { "a.fake": "one\n" }, { before: [refusing()] }, [tool]);
  }

  test("a request that fails: the tool runs again on the new engine", async () => {
    const { call } = switching(async ({ run, refuse }) => {
      if (run === 1) await refuse().then(() => Promise.reject(new Error("too late")));
    });
    expect(await call("switching", {})).toEqual({ text: "2:fake-engine" });
  });

  test("after an answer, and when the tool hides the error", async () => {
    const { call } = switching(async ({ run, refuse }) => {
      if (run === 1) await refuse().catch(() => {});
    });
    expect(await call("switching", {})).toEqual({ text: "2:fake-engine" });
    // The switch of an earlier call is no reason to repeat.
    expect(await call("switching", {})).toEqual({ text: "3:fake-engine" });
  });

  test("in the write phase: the first answer stands", async () => {
    const { call } = switching(async ({ refuse, ctx }) => {
      await ctx.uncancellable(async () => void (await refuse().catch(() => {})));
    });
    expect(await call("switching", {})).toEqual({ text: "1:first-engine" });
  });

  test("the folders that a move made are gone before the repeat", async () => {
    const seen: string[][] = [];
    const { env, call } = switching(async ({ run, refuse, ctx, root }) => {
      seen.push(await ctx.makeDirs(join(root, "new/deep")));
      if (run > 1) return;
      await refuse().catch(() => {});
      for (const d of [...(seen[0] ?? [])].reverse()) await ctx.removeDir(d);
    });
    expect(await call("switching", {})).toEqual({ text: "2:fake-engine" });
    expect(seen[1]).toEqual(seen[0] as string[]);
    expect(seen[1]).toEqual([join(env.root, "new"), join(env.root, "new/deep")]);
  });
});

test("a source file with no read permission and a failed request: the notes in order", async () => {
  if (process.getuid?.() === 0) return;
  const { env, call } = setup({ definitionError: true }, { "a.fake": "one two\n" });
  mkdirSync(join(env.root, "sub"));
  writeFileSync(join(env.root, "sub/closed.fake"), "x", { mode: 0 });
  const res = await call("lsp_references", AT);
  expect(res.text.split("\n").slice(-2)).toEqual([
    "(could not read sub/closed.fake; uses there may be missing)",
    "(the language server gave no answer for the definition; the answer may be incomplete)",
  ]);
});
