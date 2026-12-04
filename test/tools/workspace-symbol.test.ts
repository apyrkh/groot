import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MAX_FILE_BYTES } from "../../src/core/dependents";
import { createToolCore, type ToolSpec } from "../../src/core/tool-core";
import { MAX_WARM_PROJECTS } from "../../src/core/workspace";
import { createLogger } from "../../src/logger";
import { MAX_OPEN_DOCS } from "../../src/lsp/document-store";
import { createTsProvider } from "../../src/providers/ts";
import { vtslsWorkspaceSymbols } from "../../src/providers/ts/navto";
import type { EngineSetup, LanguageProvider } from "../../src/providers/types";
import { detectRuntime } from "../../src/runtime";
import {
  formatWorkspaceSymbol,
  type WorkspaceSymbolEntry,
  warmupNote,
} from "../../src/tools/format/workspace-symbol";
import { outlineTool } from "../../src/tools/outline";
import { type SymbolSearch, workspaceSymbolTool } from "../../src/tools/workspace-symbol";
import { makeEnv, type TestEnv } from "../fake-lsp/helpers";
import type { Scenario } from "../fake-lsp/server";
import { copyFixture } from "../fixture-helpers";
import { expectGolden } from "./golden";

const runtime = { ...detectRuntime(), writeStderr: () => {} };
const logger = createLogger(runtime, "error");

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

const e = (name: string, label: string, path: string, line?: number): WorkspaceSymbolEntry => ({
  name,
  label,
  path,
  ...(line ? { line } : {}),
});

describe("formatWorkspaceSymbol", () => {
  const entries = [
    e("parseConfig", "function", "src/config/parse.ts", 42),
    e("ParseOptions", "interface", "src/config/parse.ts", 12),
    e("ConfigError.format", "method", "src/config/parse.ts", 90),
  ];
  test("one line per match", () => {
    expectGolden("fmt-wsym-shape", formatWorkspaceSymbol({ query: "parse", entries, total: 3 }));
  });
  test("a cut says how to get more", () => {
    expectGolden(
      "fmt-wsym-more",
      formatWorkspaceSymbol({ query: "parse", entries: entries.slice(0, 2), total: 30 }),
    );
    const max = Array.from({ length: 100 }, (_, i) => e(`s${i}`, "const", "a.ts", i + 1));
    expect(formatWorkspaceSymbol({ query: "s", entries: max, total: 140 }).split("\n").at(-1)).toBe(
      "+40 more → a longer query",
    );
  });
  test("no match, no line, notes", () => {
    expect(formatWorkspaceSymbol({ query: "zzz", entries: [], total: 0 })).toBe(
      'no symbol matches "zzz"',
    );
    expect(
      formatWorkspaceSymbol({
        query: "a",
        entries: [e("a", "const", "a.ts")],
        total: 1,
        notes: ["(note)"],
      }),
    ).toBe("a  const  a.ts\n(note)");
  });
  test("warm-up note", () => {
    const warm = {
      projects: 40,
      loaded: 16,
      opened: 16,
      capped: true,
      projectsCapped: true,
      full: false,
      ready: true,
      ms: 0,
    };
    expectGolden("fmt-wsym-capped", warmupNote(warm) as string);
    expect(warmupNote({ ...warm, capped: false, projectsCapped: false })).toBeUndefined();
    expect(warmupNote({ ...warm, loaded: 40 })).toContain("too large");
    // Both causes: both lines, the shorter wording.
    expect(warmupNote({ ...warm, loaded: 40, filesLeft: 3 })).toBe(
      "(3 more files hold the query but stayed closed at the open-file limit; use a longer query or rg)\n(workspace too large to scan fully; some projects may not be searched)",
    );
    expect(warmupNote({ ...warm, projectsCapped: false, filesLeft: 1 })).toBe(
      "(1 more file holds the query but stayed closed at the open-file limit; use a longer query or rg)",
    );
    expect(warmupNote({ ...warm, projects: 60, loaded: 50, full: true })).toBe(
      "(searched 50 of 60 projects; the open-file limit is reached, use rg for the rest)",
    );
  });
});

describe("lsp_workspace_symbol on the TS fixtures (ts-ls)", () => {
  function setup(name: "single" | "monorepo", ts7 = false) {
    const fx = copyFixture(name, ts7 ? { ts7: true } : {});
    const core = createToolCore({
      runtime,
      logger,
      providers: [createTsProvider({ logger })],
      tools: [workspaceSymbolTool, outlineTool],
    });
    cleanups.push(() => fx.cleanup());
    cleanups.push(() => core.dispose());
    return {
      fx,
      call: (args: Record<string, unknown>) =>
        core.run("lsp_workspace_symbol", args, { root: fx.dir }),
      outline: (file: string) => core.run("outline", { file }, { root: fx.dir }),
    };
  }
  const prefix = (ts7: boolean) => (ts7 ? "tsgo" : "ts-ls");

  for (const ts7 of [false, true]) {
    describe(prefix(ts7), () => {
      test("monorepo: a symbol of a package with no open file", async () => {
        const { call } = setup("monorepo", ts7);
        for (const [name, query] of [
          ["token", "Token"],
          ["lookup", "lookupToken"],
          ["sum", "sumAll"],
        ] as const) {
          const res = await call({ query });
          expect(res.isError).toBeUndefined();
          expectGolden(`${prefix(ts7)}-mono-wsym-${name}`, res.text);
        }
      }, 60_000);

      test("monorepo: matches as data, with the TS tiers", async () => {
        const { call } = setup("monorepo", ts7);
        const data = (await call({ query: "a" })).data as SymbolSearch;
        const rows = data.entries.map((m) => `${m.path}:${m.line} ${m.name} ${m.tier}`);
        expect(rows).toContain("packages/app-a/src/shape.ts:3 Square 1");
        expect(rows).toContain("packages/app-a/src/shape.ts:4 Square.area 2");
        for (const m of data.entries) expect(m.lineText.length).toBeGreaterThan(0);
      }, 60_000);

      test("monorepo: the last file used does not narrow the search", async () => {
        const { call, outline } = setup("monorepo", ts7);
        const first = await call({ query: "lookupToken" });
        // ts-ls itself searches only the projects of the file it used last.
        expect((await outline("packages/app-a/src/index.ts")).isError).toBeUndefined();
        expect((await call({ query: "lookupToken" })).text).toBe(first.text);
        expect(first.text).toContain("packages/core/src/lookup.ts:4");
      }, 60_000);

      test("monorepo: a tool config at a package root is not the warm file", async () => {
        const { fx, call } = setup("monorepo", ts7);
        // Outside the package tsconfig (include: src): opening it loads no project.
        writeFileSync(join(fx.dir, "packages/core/vitest.config.ts"), "export default {};\n");
        expect((await call({ query: "lookupToken" })).text).toBe(
          "lookupToken  function  packages/core/src/lookup.ts:4",
        );
      }, 60_000);

      test("single package", async () => {
        const { call } = setup("single", ts7);
        const res = await call({ query: "findCatalog" });
        expect(res.isError).toBeUndefined();
        expectGolden(`${prefix(ts7)}-single-wsym-catalog`, res.text);
      }, 60_000);

      test("limit, no match and bad input", async () => {
        const { call } = setup("monorepo", ts7);
        const one = await call({ query: "Token", limit: 1 });
        expect(one.text.split("\n")).toHaveLength(2);
        expect(one.text).toMatch(/\n\+\d+ more → --limit \d+ or a longer query$/);
        const none = await call({ query: "qqqNoSuchSymbol" });
        expect(none.text).toBe('no symbol matches "qqqNoSuchSymbol"');
        expect(none.isError).toBeUndefined();
        expect(await call({ query: "  " })).toEqual({
          text: 'bad argument "query": must not be empty',
          isError: true,
        });
        expect((await call({ query: "a", limit: 101 })).isError).toBe(true);
      }, 60_000);
    });
  }
});

describe("lsp_workspace_symbol with the fake server", () => {
  let env: TestEnv;
  afterEach(() => env?.cleanup());

  /** Lists the documents the fake server has open, to see what the warm-up opened. */
  const stateTool: ToolSpec = {
    name: "state",
    args: [],
    async run(ctx) {
      // pkg00/src/f0.fake is the anchor, so this opens nothing new.
      const { handle } = await ctx.server("pkg00/src/f0.fake");
      const s = await handle.request<{ openDocs: string[] }>("fake/state");
      return { text: JSON.stringify(s.openDocs.map((u) => ctx.fromFileUri(u))) };
    },
  };

  function make(
    scenario: Scenario,
    opts: {
      perProject?: boolean;
      projects?: number;
      files?: number;
      beside?: boolean;
      isolateAll?: boolean;
      /** Files no project config owns (the rest are owned). */
      isolate?: (rel: string) => boolean;
      cap?: number;
      /** Like tsgo: per-project search, but projects it loads on its own are not told. */
      queryProjects?: boolean;
    } = {},
  ) {
    const cap = opts.cap;
    const wrap = (s: EngineSetup): EngineSetup => ({
      ...s,
      ...(cap ? { workspaceSymbolCap: cap } : {}),
      ...(opts.queryProjects ? { workspaceSymbolQueryProjects: true } : {}),
    });
    env = makeEnv(
      { diagnosticsMs: 0, ...scenario },
      {
        quietMs: 50,
        workspaceSymbolPerProject: opts.perProject === true,
        wrapSetup: wrap,
        ...(opts.beside
          ? { ignoredBeside: { dirs: ["out"], files: ["make.file"], besideDirs: ["src"] } }
          : {}),
      },
    );
    for (let i = 0; i < (opts.projects ?? 0); i++) {
      const dir = `pkg${String(i).padStart(2, "0")}`;
      env.file(`${dir}/proj.json`, "{}");
      for (let k = 0; k < (opts.files ?? 1); k++) env.file(`${dir}/src/f${k}.fake`);
    }
    env.file("fake.root", "");
    const core = createToolCore({
      runtime: env.runtime,
      logger: env.logger,
      providers: [
        opts.isolateAll
          ? { ...env.provider, fileScope: async () => () => "isolated" as const }
          : opts.isolate
            ? {
                ...env.provider,
                fileScope: async () => (rel: string) =>
                  opts.isolate?.(rel) ? ("isolated" as const) : undefined,
              }
            : env.provider,
      ],
      tools: [workspaceSymbolTool, stateTool],
    });
    cleanups.push(() => core.dispose());
    const root = env.root;
    return {
      root,
      ask: (query = "Thing", limit?: number) =>
        core.run("lsp_workspace_symbol", { query, ...(limit ? { limit } : {}) }, { root }),
      open: async () => JSON.parse((await core.run("state", {}, { root })).text) as string[],
    };
  }

  test("no capability: a one-line error", async () => {
    const { ask } = make({}, { projects: 1 });
    expect(await ask()).toEqual({
      text: "this language server has no workspace symbol support; use rg",
      isError: true,
    });
  });

  test("no source files: a one-line error", async () => {
    const { ask } = make({ workspaceSymbol: [] });
    expect((await ask()).text).toBe("no source files of a supported language in the workspace");
  });

  test("lists matches with kinds and containers, skips ignored dirs, dedupes", async () => {
    const { ask, root } = make(
      {
        workspaceSymbol: [
          { name: "Thing", kind: 5, line: 0 },
          { name: "size", kind: 7, line: 2, containerName: "Thing" },
          { name: "Thing", kind: 5, line: 0 },
          { name: "Dep", kind: 5, line: 0, uri: "file:///elsewhere/node_modules/x/a.fake" },
          { name: "NoRange", kind: 12 },
        ],
      },
      { projects: 1 },
    );
    const res = await ask();
    expect(res.text).toBe(
      "Thing  class  pkg00/src/f0.fake:1\nThing.size  property  pkg00/src/f0.fake:3\nNoRange  function  pkg00/src/f0.fake",
    );
    expect(root).toBeTruthy();
    // The same matches as data, for the shell; a provider without `symbolTier` gives tier 2.
    const data = res.data as SymbolSearch;
    expect(data.total).toBe(3);
    expect(
      data.entries.map((m) => [m.name, m.file.slice(root.length + 1), m.line, m.tier]),
    ).toEqual([
      ["Thing", "pkg00/src/f0.fake", 1, 2],
      ["Thing.size", "pkg00/src/f0.fake", 3, 2],
      ["NoRange", "pkg00/src/f0.fake", undefined, 2],
    ]);
  });

  test("data keeps every exact match past the limit, and says when the answer was cut", async () => {
    const many = (n: number, last = "Thing") =>
      Array.from({ length: n }, (_, i) => ({
        name: i === n - 1 ? last : "Thing",
        kind: 12,
        line: i,
      }));
    const small = make({ workspaceSymbol: many(130) }, { projects: 1 });
    const a = (await small.ask("Thing", 5)).data as SymbolSearch;
    expect(a.entries).toHaveLength(5);
    expect(a.exact).toHaveLength(130);
    expect(a.exactCut).toBe(false);
    // More matches than the tool looks at, ending on an exact name: more may follow.
    const big = make({ workspaceSymbol: many(520) }, { projects: 1 });
    const b = (await big.ask("Thing", 5)).data as SymbolSearch;
    expect(b.exact).toHaveLength(500);
    expect(b.exactCut).toBe(true);
    // Exact names past the 500 looked at, then longer names: the cut lost exact names.
    const mixed = (exacts: number, n: number) =>
      Array.from({ length: n }, (_, i) => ({
        name: i < exacts ? "Thing" : "ThingElse",
        kind: 12,
        line: i,
      }));
    const over = make({ workspaceSymbol: mixed(510, 520) }, { projects: 1 });
    const c = (await over.ask("Thing", 5)).data as SymbolSearch;
    expect(c.exact).toHaveLength(500);
    expect(c.exactCut).toBe(true);
    // The exact names end inside the part looked at: none was lost.
    const ranked = make({ workspaceSymbol: mixed(300, 520) }, { projects: 1 });
    const d = (await ranked.ask("Thing", 5)).data as SymbolSearch;
    expect(d.exact).toHaveLength(300);
    expect(d.exactCut).toBe(false);
  });

  test("an answer at the engine's cap is cut when exact names may be lost", async () => {
    const names = (...n: string[]) => n.map((name, line) => ({ name, kind: 12, line }));
    const cutOf = async (list: string[], perProject: boolean) => {
      const m = make({ workspaceSymbol: names(...list) }, { projects: 1, perProject, cap: 4 });
      return ((await m.ask("Thing", 5)).data as SymbolSearch).exactCut;
    };
    // One ranked answer: only a last entry with the exact name can hide more.
    expect(await cutOf(["Thing", "Thing", "Thing", "Thing"], false)).toBe(true);
    expect(await cutOf(["Thing", "Thing", "ThingA", "ThingB"], false)).toBe(false);
    expect(await cutOf(["Thing", "Thing", "Thing"], false)).toBe(false);
    // Answers of several projects, each cut and ranked on its own, then joined.
    expect(await cutOf(["Thing", "Thing", "ThingA", "ThingB", "ThingC"], true)).toBe(true);
    expect(await cutOf(["ThingA", "ThingB", "ThingC", "ThingD"], true)).toBe(false);
  });

  test("a folder named like build output is skipped only beside a build file", async () => {
    const symbols: NonNullable<Scenario["workspaceSymbol"]> = [];
    const { ask, root } = make({ workspaceSymbol: symbols }, { projects: 1, beside: true });
    const outside = realpathSync(mkdtempSync(join(tmpdir(), "groot-wsym-out-")));
    cleanups.push(() => rmSync(outside, { recursive: true, force: true }));
    for (const dir of [root, outside]) {
      writeFileSync(join(dir, "make.file"), "");
      mkdirSync(join(dir, "out"));
    }
    mkdirSync(join(root, "pkg00/src/out"));
    for (const [name, path] of [
      ["Gen", join(root, "out/g.fake")],
      ["Src", join(root, "pkg00/src/out/s.fake")],
      ["Far", join(outside, "out/f.fake")],
    ] as const) {
      writeFileSync(path, "x\n");
      symbols.push({ name, kind: 5, line: 0, uri: runtime.toFileUri(path) });
    }
    expect((await ask("x")).text).toBe("Src  class  pkg00/src/out/s.fake:1");
  });

  test("a folder named like build output is also skipped beside a src folder", async () => {
    const symbols: NonNullable<Scenario["workspaceSymbol"]> = [];
    const { ask, root } = make({ workspaceSymbol: symbols }, { projects: 1, beside: true });
    mkdirSync(join(root, "pkg00/out"));
    mkdirSync(join(root, "pkg00/src/out"));
    for (const [name, path] of [
      ["Gen", join(root, "pkg00/out/g.fake")],
      ["Src", join(root, "pkg00/src/out/s.fake")],
    ] as const) {
      writeFileSync(path, "x\n");
      symbols.push({ name, kind: 5, line: 0, uri: runtime.toFileUri(path) });
    }
    expect((await ask("x")).text).toBe("Src  class  pkg00/src/out/s.fake:1");
  });

  test("limit cuts and says how to get more", async () => {
    const many = Array.from({ length: 5 }, (_, i) => ({ name: `T${i}`, kind: 12, line: i }));
    const { ask } = make({ workspaceSymbol: many }, { projects: 1 });
    const res = await ask("T", 2);
    expect(res.text.split("\n")).toHaveLength(3);
    expect(res.text.split("\n").at(-1)).toBe("+3 more → --limit 5 or a longer query");
  });

  test("a server that needs no warm-up gets one file", async () => {
    const { ask, open } = make({ workspaceSymbol: [] }, { projects: 5 });
    await ask();
    expect(await open()).toHaveLength(1);
  });

  test("stray files of another language start no server when one language has a project", async () => {
    env = makeEnv({ diagnosticsMs: 0, workspaceSymbol: [] }, { quietMs: 50 });
    env.file("fake.root", "");
    env.file("scripts/tool.stray");
    let starts = 0;
    const stray: LanguageProvider = {
      ...env.provider,
      id: "stray",
      extensions: [".stray"],
      projectMarkers: ["stray.toml"],
      languageIdFor: (p) => (p.endsWith(".stray") ? "stray" : undefined),
      engines: async () => {
        starts++;
        throw new Error("no stray server");
      },
    };
    const core = createToolCore({
      runtime: env.runtime,
      logger: env.logger,
      providers: [env.provider, stray],
      tools: [workspaceSymbolTool],
      // Each ask may try the failing start again.
      restartBackoffMs: 0,
    });
    cleanups.push(() => core.dispose());
    const ask = () => core.run("lsp_workspace_symbol", { query: "Thing" }, { root: env.root });
    // Only stray files: that language is searched.
    expect((await ask()).isError).toBe(true);
    expect(starts).toBe(1);
    // A project of the other language: the stray files are left out.
    env.file("pkg/proj.json", "{}");
    env.file("pkg/src/a.fake");
    expect((await ask()).text).toBe('no symbol matches "Thing"');
    expect(starts).toBe(1);
    // A project of its own: both are searched.
    env.file("scripts/stray.toml", "");
    expect((await ask()).text).toBe('no symbol matches "Thing"');
    expect(starts).toBe(2);
  });

  test("a per-project server gets one file per project", async () => {
    const { ask, open, root } = make(
      { workspaceSymbol: [] },
      { perProject: true, projects: 4, files: 2 },
    );
    const res = await ask();
    expect(res.text).toBe('no symbol matches "Thing"');
    expect((await open()).sort()).toEqual([0, 1, 2, 3].map((i) => `${root}/pkg0${i}/src/f0.fake`));
  });

  test("the cap is said, and a repeat call goes on", async () => {
    const total = MAX_WARM_PROJECTS + 4;
    const { ask, open } = make({ workspaceSymbol: [] }, { perProject: true, projects: total });
    const first = await ask();
    expect(first.text).toBe(
      `no symbol matches "Thing"\n(searched ${MAX_WARM_PROJECTS} of ${total} projects; repeat the command to load more, or use a longer query, or rg for the rest)`,
    );
    expect(await open()).toHaveLength(MAX_WARM_PROJECTS);
    // Projects left unsearched: an exact-name list may miss some, so the shell lists, never runs.
    expect((first.data as SymbolSearch).exactCut).toBe(true);
    const second = await ask();
    expect(second.text).toBe('no symbol matches "Thing"');
    expect(await open()).toHaveLength(total);
    expect((second.data as SymbolSearch).exactCut).toBe(false);
  });

  test("a query engine opens one file of each project that holds the query", async () => {
    const { ask, open, root } = make(
      { workspaceSymbol: [] },
      { queryProjects: true, projects: 6, files: 3 },
    );
    env.file("pkg02/src/f2.fake", "Thing");
    env.file("pkg04/src/f1.fake", "someTHING");
    env.file("pkg05/src/f0.fake", "Other");
    const res = await ask();
    expect(res.text).toBe('no symbol matches "Thing"');
    expect((res.data as SymbolSearch).exactCut).toBe(false);
    // The anchor, then the file that holds the query in each project; pkg01, pkg03, pkg05 stay closed.
    expect((await open()).sort()).toEqual([
      `${root}/pkg00/src/f0.fake`,
      `${root}/pkg02/src/f2.fake`,
      `${root}/pkg04/src/f1.fake`,
    ]);
  });

  test("a query engine does not pick a file no config owns for its project, and opens it as an extra", async () => {
    const { ask, open, root } = make(
      { workspaceSymbol: [] },
      { queryProjects: true, projects: 4, files: 2, isolate: (rel) => rel === "pkg02/a.fake" },
    );
    // First in warm-up order (shallower), but outside the package's config.
    env.file("pkg02/a.fake", "Thing");
    env.file("pkg02/src/f1.fake", "Thing");
    const res = await ask();
    // The package is loaded by its own file; the isolated file is opened after it, so its
    // declarations are searched too (it is no project's pick).
    expect((await open()).sort()).toEqual([
      `${root}/pkg00/src/f0.fake`,
      `${root}/pkg02/a.fake`,
      `${root}/pkg02/src/f1.fake`,
    ]);
    expect((res.data as SymbolSearch).exactCut).toBe(false);
  });

  test("files no config owns: a broad query does not keep a later query's file closed", async () => {
    const { ask, open, root } = make(
      { workspaceSymbol: [] },
      { queryProjects: true, projects: 2, isolate: (rel) => rel.startsWith("pkg01/x") },
    );
    for (let k = 0; k < MAX_OPEN_DOCS + 10; k++) env.file(`pkg01/x${k}.fake`, "Thing");
    env.file("pkg01/xlonely.fake", "Lonely");
    await ask();
    expect(await open()).toHaveLength(MAX_OPEN_DOCS);
    const res = await ask("Lonely");
    expect(res.text).toBe('no symbol matches "Lonely"');
    expect((res.data as SymbolSearch).exactCut).toBe(false);
    const files = await open();
    expect(files).toContain(`${root}/pkg01/xlonely.fake`);
    // The project's own file stays open: it keeps the project loaded.
    expect(files).toContain(`${root}/pkg00/src/f0.fake`);
  });

  test("a query engine counts a file too large to read as a holder", async () => {
    const { ask, open, root } = make({ workspaceSymbol: [] }, { queryProjects: true, projects: 4 });
    env.file("pkg02/src/f0.fake", "x".repeat(MAX_FILE_BYTES + 1));
    await ask();
    expect((await open()).sort()).toEqual([
      `${root}/pkg00/src/f0.fake`,
      `${root}/pkg02/src/f0.fake`,
    ]);
  });

  test("a query engine: more projects hold the query than the cap, so the search is cut", async () => {
    const total = MAX_WARM_PROJECTS + 3;
    const { ask, open } = make(
      { workspaceSymbol: [] },
      { queryProjects: true, projects: total + 2 },
    );
    for (let i = 1; i <= total; i++)
      env.file(`pkg${String(i).padStart(2, "0")}/src/f0.fake`, "Thing");
    const first = await ask();
    expect(first.text).toBe(
      `no symbol matches "Thing"\n(searched ${total + 2 - 3} of ${total + 2} projects; repeat the command to load more, or use a longer query, or rg for the rest)`,
    );
    expect((first.data as SymbolSearch).exactCut).toBe(true);
    const second = await ask();
    expect(second.text).toBe('no symbol matches "Thing"');
    expect((second.data as SymbolSearch).exactCut).toBe(false);
    // The anchor and every project that holds the query; the other project stays closed.
    expect(await open()).toHaveLength(total + 1);
  });

  test("the warm-up stops at the open-file limit and closes nothing", async () => {
    const total = MAX_OPEN_DOCS + 10;
    const { ask, open } = make({ workspaceSymbol: [] }, { perProject: true, projects: total });
    let last = "";
    for (let i = 0; i < Math.ceil(total / MAX_WARM_PROJECTS); i++) last = (await ask()).text;
    expect(last).toBe(
      `no symbol matches "Thing"\n(searched ${MAX_OPEN_DOCS} of ${total} projects; the open-file limit is reached, use rg for the rest)`,
    );
    const files = await open();
    expect(files).toHaveLength(MAX_OPEN_DOCS);
    expect(files.some((f) => f.includes("/pkg00/"))).toBe(true);
  });

  test("every file isolated: the files that hold the query open too, whole words first", async () => {
    const { ask, open, root } = make(
      { workspaceSymbol: [] },
      { projects: 1, files: 8, isolateAll: true },
    );
    env.file("pkg00/src/f3.fake", "Thing");
    env.file("pkg00/src/f5.fake", "SomeThingElse");
    env.file("pkg00/src/f6.fake", "thing");
    expect((await ask()).text).toBe('no symbol matches "Thing"');
    const src = `${root}/pkg00/src`;
    expect((await open()).sort()).toEqual([
      `${src}/f0.fake`,
      `${src}/f3.fake`,
      `${src}/f5.fake`,
      `${src}/f6.fake`,
    ]);
  });

  test("every file isolated, more matches than can stay open: the count of the rest", async () => {
    const { ask, open } = make(
      { workspaceSymbol: [] },
      { projects: 1, files: 60, isolateAll: true },
    );
    for (let k = 0; k < 60; k++) env.file(`pkg00/src/f${k}.fake`, "Thing");
    expect((await ask()).text).toBe(
      'no symbol matches "Thing"\n(10 more files hold the query but stayed closed at the open-file limit; use a longer query or rg)',
    );
    expect(await open()).toHaveLength(MAX_OPEN_DOCS);
  });

  test("every file isolated: a broad query does not keep a later query's file closed", async () => {
    const { ask, open, root } = make(
      { workspaceSymbol: [] },
      { projects: 1, files: 61, isolateAll: true },
    );
    for (let k = 0; k < 60; k++) env.file(`pkg00/src/f${k}.fake`, "Thing");
    env.file("pkg00/src/f60.fake", "Lonely");
    await ask();
    expect(await open()).toHaveLength(MAX_OPEN_DOCS);
    expect((await ask("Lonely")).text).toBe('no symbol matches "Lonely"');
    expect(await open()).toContain(`${root}/pkg00/src/f60.fake`);
  });

  test("a project group in the root: only the warm-up file opens, as before", async () => {
    const { ask, open, root } = make({ workspaceSymbol: [] }, { projects: 1, files: 4 });
    env.file("pkg00/src/f2.fake", "Thing");
    await ask();
    expect(await open()).toEqual([`${root}/pkg00/src/f0.fake`]);
  });
});

describe("vtslsWorkspaceSymbols", () => {
  test("drops the () that vtsls adds to function names", async () => {
    const answer = [
      { name: "lookupToken()", kind: 12 },
      { name: "TokenCache", kind: 5 },
    ];
    const res = await vtslsWorkspaceSymbols("Token", async (method, params) => {
      expect(method).toBe("workspace/symbol");
      expect(params).toEqual({ query: "Token" });
      return answer;
    });
    expect(res).toEqual([
      { name: "lookupToken", kind: 12 },
      { name: "TokenCache", kind: 5 },
    ]);
    expect(await vtslsWorkspaceSymbols("x", async () => null)).toEqual([]);
  });
});
