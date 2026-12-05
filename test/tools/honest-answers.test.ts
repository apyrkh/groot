// Answers that say what they did not check, and `impl` without nameless object literals, on
// the real engines. The files are added to a copy of the fixture.
import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { detectRuntime } from "../../src/runtime";
import { allTools } from "../../src/tools";
import { copyFixture } from "../fixture-helpers";
import { expectGolden } from "./golden";

const runtime = { ...detectRuntime(), writeStderr: () => {} };
const logger = createLogger(runtime, "error");

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

const STORE = `export interface Store {
  get(key: string): string | undefined;
}

export class MemoryStore implements Store {
  get(_key: string) {
    return undefined;
  }
}

export function makeStore(): Store {
  return {
    get: () => undefined,
  };
}

export const nullStore: Store = {
  get: () => undefined,
};

export const other = {
  get: (_k: string) => undefined,
} satisfies Store;

const StoreClass = class implements Store {
  get() {
    return undefined;
  }
};
export { StoreClass };

export function useStore(s: Store = { get: () => "x" }) {
  return s;
}
`;

const FILES: Record<string, string> = {
  "src/store.ts": STORE,
  "src/lib/date.ts": `export function formatDate(d: Date): string {\n  return d.toISOString();\n}\n`,
  "src/feed.ts": `import { formatDate } from "./lib/date";\nexport const stamp = () => formatDate(new Date());\n`,
  "src/pages/index.astro": `---\nimport { formatDate } from "../lib/date";\nconst today = formatDate(new Date());\n---\n<p>{today}</p>\n`,
  "src/components/Post.vue": `<script setup lang="ts">\nimport { formatDate } from "../lib/date";\n</script>\n`,
  // A sibling: on a move, its import holds the old name alone.
  "src/lib/Badge.svelte": `<script lang="ts">\nimport { formatDate } from "./date";\n</script>\n`,
  "dist/index.html": `<p>formatDate</p>\n`,
  // A local named like a word of the .astro page: no file there can use it.
  "src/clock.ts": `export function clock(offset: number) {\n  const today = new Date();\n  return today.getTime() + offset;\n}\n`,
};

async function answers(engine: "ts-ls" | "tsgo") {
  const fx = copyFixture("single", { ts7: engine === "tsgo" });
  for (const [rel, text] of Object.entries(FILES)) {
    mkdirSync(dirname(join(fx.dir, rel)), { recursive: true });
    writeFileSync(join(fx.dir, rel), text);
  }
  const core = createToolCore({
    runtime,
    logger,
    providers: [createTsProvider({ logger, engine })],
    tools: allTools,
  });
  cleanups.push(() => fx.cleanup());
  cleanups.push(() => core.dispose());
  const call = async (tool: string, args: Record<string, unknown>) => {
    const res = await core.run(tool, args, { root: fx.dir });
    expect(res.isError).toBeUndefined();
    return res.text;
  };
  const date = { file: "src/lib/date.ts", line: 1, symbol: "formatDate" };
  return [
    await call("lsp_definition", {
      file: "src/store.ts",
      line: 1,
      symbol: "Store",
      kind: "implementation",
    }),
    await call("lsp_definition", {
      file: "src/store.ts",
      line: 2,
      symbol: "get",
      kind: "implementation",
    }),
    await call("lsp_references", date),
    await call("symbol_brief", date),
    await call("lsp_rename", { ...date, newName: "formatDay", dryRun: true }),
    await call("lsp_references", { file: "src/clock.ts", line: 2, symbol: "today" }),
    await call("lsp_rename", {
      file: "src/clock.ts",
      line: 2,
      symbol: "today",
      newName: "now",
      dryRun: true,
    }),
    await call("lsp_move_file", {
      file: "src/lib/date.ts",
      newPath: "src/util/date.ts",
      dryRun: true,
    }),
  ].join("\n---\n");
}

describe("honest answers on the real engines", () => {
  test("ts-ls: impl without nameless literals and their members; notes for .astro and .vue files, none for a local", async () => {
    expectGolden("ts-ls-honest", await answers("ts-ls"));
  }, 90_000);

  test("tsgo: the same", async () => {
    expectGolden("tsgo-honest", await answers("tsgo"));
  }, 90_000);
});
