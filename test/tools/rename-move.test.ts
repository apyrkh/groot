import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createToolCore, type ToolSpec } from "../../src/core/tool-core";
import { allTools } from "../../src/tools";
import { makeEnv } from "../fake-lsp/helpers";
import type { Scenario } from "../fake-lsp/server";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

const word = (line: number, character: number) => ({
  range: { start: { line, character }, end: { line, character: character + 4 } },
  newText: "Root",
});

/** Text edits and a file rename, in documentChanges. */
const edit = {
  changes: { "{root}/Use.fake": [word(0, 0)] },
  documentChanges: [
    { textDocument: { uri: "{root}/Base.fake", version: 1 }, edits: [word(0, 6)] },
    { textDocument: { uri: "{root}/Use.fake", version: 1 }, edits: [word(0, 0)] },
    { kind: "rename", oldUri: "{root}/Base.fake", newUri: "{root}/Root.fake" },
  ],
};

/** The notifications the fake server got, in order. */
const receivedTool: ToolSpec = {
  name: "received",
  args: [],
  async run(ctx) {
    const { handle } = await ctx.server("Use.fake");
    const s = await handle.request<{ received: string[] }>("fake/state");
    return { text: JSON.stringify(s.received) };
  },
};

/** The `workspaceEdit` client capability the fake server got. */
const capsTool: ToolSpec = {
  name: "edit-caps",
  args: [],
  async run(ctx) {
    const { handle } = await ctx.server("Use.fake");
    const s = await handle.request<{ clientCaps: { workspace: { workspaceEdit?: unknown } } }>(
      "fake/state",
    );
    return { text: JSON.stringify(s.clientCaps.workspace.workspaceEdit ?? null) };
  },
};

function setup(renameEdit: unknown = edit, more: Scenario = {}) {
  const env = makeEnv({ renameEdit, diagnosticsMs: 0, ...more }, { quietMs: 50 });
  cleanups.push(() => env.cleanup());
  env.file("Base.fake", "class Base {}\n");
  env.file("Use.fake", "Base b;\n");
  const core = createToolCore({
    runtime: env.runtime,
    logger: env.logger,
    providers: [env.provider],
    tools: [...allTools, receivedTool, capsTool],
  });
  cleanups.push(() => core.dispose());
  const run = (tool: string, args: Record<string, unknown>) =>
    core.run(tool, args, { root: env.root });
  return { env, run };
}

const args = { file: "Base.fake", line: 1, symbol: "Base", newName: "Root" };

test("a file rename from the server is refused and nothing is written", async () => {
  const { env, run } = setup();
  const r = await run("lsp_rename", args);
  expect(r.isError).toBe(true);
  expect(r.text).toContain("file operation (rename of");
  expect(readFileSync(`${env.root}/Base.fake`, "utf8")).toBe("class Base {}\n");
});

test("the client declares no resource operations, so servers send no file renames", async () => {
  const { run } = setup();
  expect((await run("edit-caps", {})).text).toBe("null");
});

test("a rename that only edits text tells the server the files changed; a dry run does not", async () => {
  const textOnly = {
    documentChanges: [
      { textDocument: { uri: "{root}/Base.fake", version: 1 }, edits: [word(0, 6)] },
      { textDocument: { uri: "{root}/Use.fake", version: 1 }, edits: [word(0, 0)] },
    ],
  };
  const { run } = setup(textOnly);
  const events = async () =>
    (JSON.parse((await run("received", {})).text) as string[]).filter(
      (m) => m === "workspace/didChangeWatchedFiles",
    ).length;
  await run("lsp_rename", { ...args, dryRun: true });
  const dry = await events();
  const r = await run("lsp_rename", args);
  expect(r.isError).toBeUndefined();
  expect(await events()).toBeGreaterThan(dry);
});

const textOnly = {
  documentChanges: [
    { textDocument: { uri: "{root}/Base.fake", version: 1 }, edits: [word(0, 6)] },
    { textDocument: { uri: "{root}/Use.fake", version: 1 }, edits: [word(0, 0)] },
  ],
};

test("a new name that no file holds costs no request; one in a comment is checked", async () => {
  const { env, run } = setup(textOnly);
  const asked = async () =>
    (JSON.parse((await run("received", {})).text) as string[]).filter(
      (m) => m === "textDocument/references",
    ).length;
  expect((await run("lsp_rename", { ...args, dryRun: true })).isError).toBeUndefined();
  expect(await asked()).toBe(0);
  env.file("Note.fake", "// Root\n");
  await run("lsp_rename", { ...args, dryRun: true });
  expect(await asked()).toBe(2);
});

test("a name in use and no answer of the server: refused, a dry run says it", async () => {
  const { env, run } = setup(textOnly, { referencesIn: [] });
  env.file("Note.fake", "// Root\n");
  const real = await run("lsp_rename", args);
  expect(real).toEqual({
    isError: true,
    text: 'rename not started, nothing written: "Root" is already used here, and the language server could not check that every place keeps its meaning. Use another name, or --dry-run for the edits and make them by hand',
  });
  expect(readFileSync(`${env.root}/Base.fake`, "utf8")).toBe("class Base {}\n");
  const dry = await run("lsp_rename", { ...args, dryRun: true });
  expect(dry.isError).toBeUndefined();
  expect(dry.text).toEndWith(
    '("Root" is already used here: the language server could not check that every place keeps its meaning; without --dry-run this rename is refused)',
  );
});
