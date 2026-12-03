import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { createToolCore, type ToolSpec } from "../../src/core/tool-core";
import { allTools } from "../../src/tools";
import { makeEnv, sleep } from "../fake-lsp/helpers";
import type { Scenario } from "../fake-lsp/server";
import { expectGolden } from "./golden";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

const EXPORTS = {
  "./lib": ["format", "parse"],
  "./money": ["format"],
  "./util": ["slugify", "lower"],
  "./user": ["User"],
};
/** Missing: User, slugify and lower (one module each), format (two modules). Unused: zeta. */
const APP = "import zeta from ./zeta\nimport a from ./a\n\n@User @slugify @lower @format @a\n";

const stateTool: ToolSpec = {
  name: "state",
  description: "",
  args: [],
  async run(ctx) {
    const { handle } = await ctx.server("src/app.fake");
    const s = await handle.request<{ received: string[] }>("fake/state");
    return { text: JSON.stringify(s.received) };
  },
};

function setup(imports: Omit<NonNullable<Scenario["imports"]>, "exports">, app = APP) {
  const env = makeEnv(
    { diag: { mode: "push" }, imports: { exports: EXPORTS, ...imports } },
    { quietMs: 50, importFix: true },
  );
  cleanups.push(() => env.cleanup());
  env.file("src/app.fake", app);
  const core = createToolCore({
    runtime: env.runtime,
    logger: env.logger,
    providers: [env.provider],
    tools: [...allTools, stateTool],
  });
  cleanups.push(() => core.dispose());
  const run = (tool: string, args: Record<string, unknown>) =>
    core.run(tool, args, { root: env.root });
  const read = (rel: string) => readFileSync(`${env.root}/${rel}`, "utf8");
  return { env, run, read };
}

const files = ["src/app.fake"];

describe("lsp_fix_imports", () => {
  test("adds sure names in passes, lists the ambiguous one, removes unused", async () => {
    const { run, read } = setup({});
    const dry = await run("lsp_fix_imports", { files, dryRun: true });
    expectGolden("fix-imports-dry", dry.text);
    expect(read("src/app.fake")).toBe(APP);

    const r = await run("lsp_fix_imports", { files });
    expectGolden("fix-imports-applied", r.text);
    // Two names from one module end in one import line; `format` is never written.
    expect(read("src/app.fake")).toBe(
      "import a from ./a\nimport User from ./user\nimport slugify, lower from ./util\n\n@User @slugify @lower @format @a\n",
    );
    // Decoy quick fixes ("Add all missing imports", "Add missing function declaration") unused.
    expect(read("src/app.fake")).not.toContain("import all");
    expect(read("src/app.fake")).not.toContain("function");
  });

  test("resolves an action that has no edit", async () => {
    const { run, read } = setup({ resolve: true });
    const r = await run("lsp_fix_imports", { files });
    expect(r.isError).toBeUndefined();
    expect(read("src/app.fake")).toContain("import User from ./user");
  });

  test("a command-only action is not applied and no command is sent", async () => {
    const { run, read } = setup({ commandOnly: true });
    const r = await run("lsp_fix_imports", { files });
    expect(r.text).toContain("not added, the server gave no edit: User (./user)");
    expect(read("src/app.fake")).not.toContain("./user");
    const received = JSON.parse((await run("state", {})).text) as string[];
    expect(received).not.toContain("workspace/executeCommand");
  });

  test("an edit for another file refuses the call", async () => {
    const { run, read } = setup({ otherFile: true });
    const r = await run("lsp_fix_imports", { files });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("also changes src/other.fake");
    expect(read("src/app.fake")).toBe(APP);
  });

  test("an engine without remove-unused says so", async () => {
    const { run, read } = setup({ noRemove: true });
    const r = await run("lsp_fix_imports", { files });
    expect(r.text).toContain("fake-engine does not remove unused imports");
    expect(read("src/app.fake")).toContain("import zeta from ./zeta");
  });

  test("a failure in a later pass undoes the earlier passes", async () => {
    // Pass 1 asks 4 names (4 requests); pass 2 fails on its first request.
    const { run, read } = setup({ failAfter: 4 });
    const r = await run("lsp_fix_imports", { files });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("fake code action failure");
    expect(r.text).toContain("earlier changes undone in src/app.fake");
    expect(read("src/app.fake")).toBe(APP);
  });

  test("names with no candidate do not hide a missing import past the first 50", async () => {
    const unknown = Array.from({ length: 55 }, (_, i) => `@n${i}`).join(" ");
    const { run, read } = setup({}, `import a from ./a\n\n${unknown} @User @a\n`);
    const r = await run("lsp_fix_imports", { files });
    expect(r.text).toContain("added: User (./user)");
    expect(r.text).not.toContain("checked the first");
    expect(read("src/app.fake")).toContain("import User from ./user");
  });

  test("a concurrent edit before the write refuses with nothing written", async () => {
    const { env, run, read } = setup({ delayMs: 150 });
    const p = run("lsp_fix_imports", { files });
    await sleep(250);
    const changed = `${APP}// edited\n`;
    writeFileSync(`${env.root}/src/app.fake`, changed);
    const r = await p;
    expect(r.isError).toBe(true);
    expect(read("src/app.fake")).toBe(changed);
  });

  test("input errors: missing file, folder", async () => {
    const { env, run } = setup({});
    env.file("src/dir/x.fake", "");
    expect((await run("lsp_fix_imports", { files: ["src/nope.fake"] })).text).toBe(
      "file not found: src/nope.fake",
    );
    expect((await run("lsp_fix_imports", { files: ["src/dir"] })).isError).toBe(true);
  });

  test("a provider without import rules says not supported", async () => {
    const env = makeEnv({ diag: { mode: "push" }, imports: { exports: EXPORTS } }, { quietMs: 50 });
    cleanups.push(() => env.cleanup());
    env.file("src/app.fake", APP);
    const core = createToolCore({
      runtime: env.runtime,
      logger: env.logger,
      providers: [env.provider],
      tools: allTools,
    });
    cleanups.push(() => core.dispose());
    const r = await core.run("lsp_fix_imports", { files }, { root: env.root });
    expectGolden("fix-imports-unsupported", r.text);
    expect(readFileSync(`${env.root}/src/app.fake`, "utf8")).toBe(APP);
  });
});
