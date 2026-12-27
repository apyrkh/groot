import { afterEach, expect, test } from "bun:test";
import { createToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { detectRuntime, type Runtime } from "../../src/runtime";
import { allTools } from "../../src/tools";
import { copyFixture } from "../fixture-helpers";

// ts-ls goldens and call patterns: the engine is pinned (tsgo has its own tests).
const runtime: Runtime = { ...detectRuntime(), writeStderr: () => {} };
const logger = createLogger(runtime, "error");
const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

test("real engine, long-lived: groot_status after one call shows one ready server", async () => {
  const fx = copyFixture("single");
  const core = createToolCore({
    runtime,
    logger,
    providers: [createTsProvider({ logger, engine: "ts-ls" })],
    tools: allTools,
    oneShot: false,
    version: "0.2.0-test",
  });
  cleanups.push(() => fx.cleanup());
  cleanups.push(() => core.dispose());
  const def = await core.run(
    "lsp_definition",
    { file: "src/index.ts", line: 3, symbol: "add" },
    { root: fx.dir },
  );
  expect(def.isError).toBeUndefined();

  const res = await core.run("groot_status", {}, { root: fx.dir });
  expect(res.isError).toBeUndefined();
  // The found block starts at its own line.
  const [header, ...servers] = res.text.split("\nlanguage servers for ")[0]?.split("\n") ?? [];
  expect(header).toBe(`groot 0.2.0-test · pid ${runtime.pid} · ${runtime.name} ${runtime.version}`);
  expect(servers).toHaveLength(1);
  const line = servers[0] ?? "";
  expect(line.startsWith(`ts  ${await runtime.realpath(fx.dir)}  `)).toBe(true);
  expect(line.slice(line.indexOf("typescript-language-server"))).toMatch(
    /^typescript-language-server · TS \d+\.\d+\.\d+ \((workspace|bundled)\) · ready · \d+(\.\d)? (MB|GB) · 1 open · idle \d+s$/,
  );
}, 60_000);
