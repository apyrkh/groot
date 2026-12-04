import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createToolCore } from "../../src/core/tool-core";
import type { LanguageProvider } from "../../src/providers/types";
import { allTools } from "../../src/tools";
import { makeEnv, type TestEnv } from "../fake-lsp/helpers";
import { createFakeProvider } from "../fake-lsp/provider";
import type { Scenario } from "../fake-lsp/server";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

const IMPORTING =
  /^fake-engine is importing the project: \d+ s so far\. A first import downloads dependencies and can take minutes\. Nothing was searched yet; repeat this call in 0 s\.$/;

function core(env: TestEnv, providers: LanguageProvider[]) {
  const c = createToolCore({
    runtime: env.runtime,
    logger: env.logger,
    providers,
    tools: allTools,
  });
  cleanups.push(() => c.dispose());
  return (tool: string, args: Record<string, unknown>) => c.run(tool, args, { root: env.root });
}

/** A second fake language (`.fk2`) whose server never sends its ready signal. */
function importingProvider(opts: { importCeilingMs?: number } = {}): LanguageProvider {
  const base = createFakeProvider(
    { workspaceSymbol: [{ name: "Thing", kind: 5, line: 0 }] },
    { readySignal: "fake/ready", capMs: 300, ...opts },
  );
  return {
    ...base,
    id: "fake2",
    extensions: [".fk2"],
    rootMarkers: [],
    projectMarkers: ["proj2.json"],
    languageIdFor: (p) => (p.endsWith(".fk2") ? "fk2" : undefined),
  };
}

test("workspace search: the ready server's symbols, then the importing text as a note", async () => {
  const scenario: Scenario = {
    diagnosticsMs: 0,
    workspaceSymbol: [{ name: "Thing", kind: 5, line: 0 }],
  };
  const env = makeEnv(scenario, { quietMs: 50 });
  cleanups.push(() => env.cleanup());
  env.file("fake.root", "");
  env.file("proj.json", "{}");
  env.file("proj2.json", "{}");
  env.file("a.fake", "Thing\n");
  env.file("b.fk2", "Thing\n");
  const call = core(env, [env.provider, importingProvider()]);
  const r = await call("lsp_workspace_symbol", { query: "Thing" });
  expect(r.isError).toBeUndefined();
  const lines = r.text.split("\n");
  expect(lines.some((l) => l.includes("a.fake:1"))).toBe(true);
  expect(lines.some((l) => l.includes("b.fk2"))).toBe(false);
  expect(lines.at(-1)).toMatch(IMPORTING);
}, 20_000);

test("workspace search with only importing servers: the importing text is the answer", async () => {
  const env = makeEnv();
  cleanups.push(() => env.cleanup());
  env.file("proj2.json", "{}");
  env.file("b.fk2", "Thing\n");
  const r = await core(env, [importingProvider()])("lsp_workspace_symbol", { query: "Thing" });
  expect(r.isError).toBeUndefined();
  expect(r.text).toMatch(IMPORTING);
}, 20_000);

test("diagnostics: an importing file shows the text in its section and is not an error", async () => {
  const env = makeEnv({ diag: { mode: "push" } }, { quietMs: 50 });
  cleanups.push(() => env.cleanup());
  env.file("a.fake", "ERR\n");
  env.file("b.fk2", "x\n");
  env.file("c.fk2", "y\n");
  const call = core(env, [env.provider, importingProvider()]);
  const t0 = Date.now();
  const r = await call("lsp_diagnostics", { files: ["a.fake", "b.fk2", "c.fk2"] });
  // One wait for the importing server, not one per file.
  expect(Date.now() - t0).toBeLessThan(900);
  expect(r.isError).toBeUndefined();
  expect(r.text).toContain("a.fake");
  expect(r.text).toMatch(/b\.fk2 — fake-engine is importing the project: /);
  expect(r.text).toMatch(/c\.fk2 — fake-engine is importing the project: /);
  const only = await call("lsp_diagnostics", { files: ["b.fk2"] });
  expect(only.isError).toBeUndefined();
}, 20_000);

test("rename on a stuck import writes nothing; dry run shows the edit, with the note", async () => {
  const env = makeEnv();
  cleanups.push(() => env.cleanup());
  const file = env.file("b.fk2", "alpha\nalpha\n");
  const call = core(env, [importingProvider({ importCeilingMs: 0 })]);
  const args = { file: "b.fk2", line: 1, symbol: "alpha", newName: "beta" };
  const r = await call("lsp_rename", args);
  expect(r.isError).toBe(true);
  expect(r.text).toBe(
    "rename not started, nothing written: the server has not finished importing the project, so the edit could be incomplete. Use --dry-run for the edits known now, or run the command again after the import finishes\n(fake-engine has not finished importing after 0 min; results may be incomplete)",
  );
  expect(readFileSync(file, "utf8")).toBe("alpha\nalpha\n");
  const dry = await call("lsp_rename", { ...args, dryRun: true });
  expect(dry.text).toEndWith(
    "(fake-engine has not finished importing after 0 min; results may be incomplete)",
  );
  expect(readFileSync(file, "utf8")).toBe("alpha\nalpha\n");
}, 20_000);
