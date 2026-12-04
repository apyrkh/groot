import { afterEach, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { createToolCore, type ToolSpec } from "../../src/core/tool-core";
import { allTools } from "../../src/tools";
import { makeEnv } from "../fake-lsp/helpers";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

const word = (line: number, character: number) => ({
  range: { start: { line, character }, end: { line, character: character + 4 } },
  newText: "Root",
});

/** Like jdtls: text edits naming the old path, then the file rename, in documentChanges. */
const edit = {
  changes: { "{root}/Use.fake": [word(0, 0)] },
  documentChanges: [
    { textDocument: { uri: "{root}/Base.fake", version: 1 }, edits: [word(0, 6)] },
    { textDocument: { uri: "{root}/Use.fake", version: 1 }, edits: [word(0, 0)] },
    { kind: "rename", oldUri: "{root}/Base.fake", newUri: "{root}/Root.fake" },
  ],
};

/** The documents the fake server has open, relative to the root. */
const openTool: ToolSpec = {
  name: "open",
  description: "",
  args: [],
  async run(ctx) {
    const { handle } = await ctx.server("Use.fake");
    const s = await handle.request<{ openDocs: string[] }>("fake/state");
    const names = s.openDocs.map((u) => ctx.fromFileUri(u).slice(handle.root.length + 1));
    return { text: names.sort().join(",") };
  },
};

/** The notifications the fake server got, in order. */
const receivedTool: ToolSpec = {
  name: "received",
  description: "",
  args: [],
  async run(ctx) {
    const { handle } = await ctx.server("Use.fake");
    const s = await handle.request<{ received: string[] }>("fake/state");
    return { text: JSON.stringify(s.received) };
  },
};

function setup(fileRenames: boolean, renameEdit: unknown = edit) {
  const env = makeEnv(
    { renameEdit, diagnosticsMs: 0, diag: { mode: "pull" } },
    { quietMs: 50, wrapSetup: (s) => ({ ...s, fileRenames }) },
  );
  cleanups.push(() => env.cleanup());
  env.file("Base.fake", "class Base {}\n");
  env.file("Use.fake", "Base b;\n");
  const core = createToolCore({
    runtime: env.runtime,
    logger: env.logger,
    providers: [env.provider],
    tools: [...allTools, openTool, receivedTool],
  });
  cleanups.push(() => core.dispose());
  const run = (tool: string, args: Record<string, unknown>) =>
    core.run(tool, args, { root: env.root });
  return { env, run };
}

const args = { file: "Base.fake", line: 1, symbol: "Base", newName: "Root" };

test("a file rename from the server moves the file with the text edits", async () => {
  const { env, run } = setup(true);
  const dry = await run("lsp_rename", { ...args, dryRun: true });
  expect(dry.text).toBe(
    "Would rename Base → Root: 2 edits in 2 files (dry run, nothing written)\nBase.fake: 1:7\nUse.fake: 1:1\nfile Base.fake → Root.fake",
  );
  expect(existsSync(`${env.root}/Root.fake`)).toBe(false);

  const r = await run("lsp_rename", args);
  expect(r.text).toBe(
    "Renamed Base → Root: 2 edits in 2 files (applied)\nBase.fake: 1:7\nUse.fake: 1:1\nfile Base.fake → Root.fake\nno new errors in 2 changed files",
  );
  expect(existsSync(`${env.root}/Base.fake`)).toBe(false);
  expect(readFileSync(`${env.root}/Root.fake`, "utf8")).toBe("class Root {}\n");
  expect(readFileSync(`${env.root}/Use.fake`, "utf8")).toBe("Root b;\n");

  // The server has the new path open, not the old one.
  expect((await run("open", {})).text).toBe("Root.fake,Use.fake");
  // It also heard of the move as file events, between the close and the open.
  const seen: string[] = JSON.parse((await run("received", {})).text);
  const at = seen.indexOf("workspace/didChangeWatchedFiles");
  expect(at).toBeGreaterThan(seen.lastIndexOf("textDocument/didClose"));
  expect(seen.indexOf("textDocument/didOpen", at)).toBeGreaterThan(at);
}, 20_000);

test("the client declares the resource operations only for an engine that asks", async () => {
  const caps = async (fileRenames: boolean) => {
    const { env } = setup(fileRenames);
    const { ServerHandle } = await import("../../src/lsp/server-handle");
    const h = await ServerHandle.start({
      runtime: env.runtime,
      logger: env.logger,
      provider: env.provider,
      root: env.root,
    });
    cleanups.push(() => h.shutdown());
    const s = await h.request<{ clientCaps: { workspace: { workspaceEdit?: unknown } } }>(
      "fake/state",
    );
    return s.clientCaps.workspace.workspaceEdit;
  };
  expect(await caps(true)).toEqual({
    documentChanges: true,
    resourceOperations: ["create", "rename", "delete"],
    failureHandling: "abort",
  });
  expect(await caps(false)).toBeUndefined();
}, 20_000);

test("without the flag a file rename is refused and nothing is written", async () => {
  const { env, run } = setup(false);
  const r = await run("lsp_rename", args);
  expect(r.isError).toBe(true);
  expect(r.text).toContain("file operation (rename of");
  expect(readFileSync(`${env.root}/Base.fake`, "utf8")).toBe("class Base {}\n");
}, 20_000);

test("a rename that only edits text tells the server the files changed; a dry run does not", async () => {
  const textOnly = {
    documentChanges: [
      { textDocument: { uri: "{root}/Base.fake", version: 1 }, edits: [word(0, 6)] },
      { textDocument: { uri: "{root}/Use.fake", version: 1 }, edits: [word(0, 0)] },
    ],
  };
  const { run } = setup(false, textOnly);
  const events = async () =>
    (JSON.parse((await run("received", {})).text) as string[]).filter(
      (m) => m === "workspace/didChangeWatchedFiles",
    ).length;
  await run("lsp_rename", { ...args, dryRun: true });
  const dry = await events();
  const r = await run("lsp_rename", args);
  expect(r.isError).toBeUndefined();
  expect(await events()).toBeGreaterThan(dry);
}, 20_000);
