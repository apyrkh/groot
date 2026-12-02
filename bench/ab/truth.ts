// Ground truth for the noisy find tasks, no model: groot's `lsp_references` on each symbol, for a
// by-hand review (the reference answers in `ref/` are written from it).
// Usage: bun run build && bun bench/ab/truth.ts <hono-get|click-invoke|mockito-mock|hono-static>
import { join } from "node:path";
import { repoRoot, startClient } from "../client";
import { javaEnvOf } from "./arms";

const cache = join(repoRoot, "spikes/.cache");
const TARGETS: Record<string, { repo: string; file: string; line: number; symbol: string }> = {
  "hono-get": { repo: "hono", file: "src/context.ts", line: 576, symbol: "get" },
  "click-invoke": { repo: "click", file: "src/click/core.py", line: 884, symbol: "invoke" },
  "mockito-mock": {
    repo: "mockito",
    file: "mockito-core/src/main/java/org/mockito/Mockito.java",
    line: 2300,
    symbol: "mock",
  },
  "hono-static": {
    repo: "hono",
    file: "src/middleware/serve-static/index.ts",
    line: 38,
    symbol: "serveStatic",
  },
};

const id = process.argv[2] ?? "";
const t = TARGETS[id];
if (!t) throw new Error(`usage: truth.ts <${Object.keys(TARGETS).join("|")}>`);
const c = await startClient(join(cache, t.repo), "node", {
  GROOT_PY_SERVER_PATH: join(repoRoot, "node_modules/.bin/basedpyright-langserver"),
  ...javaEnvOf(process.env),
});
try {
  const args = { file: t.file, line: t.line, symbol: t.symbol, limit: 200, snippets: true };
  let done = false;
  for (let i = 0; i < 40 && !done; i++) {
    const out = await c.call("lsp_references", args, 120_000);
    if (/is importing the project/.test(out)) {
      await new Promise((r) => setTimeout(r, 5_000));
      continue;
    }
    console.log(out);
    done = true;
  }
  if (!done) throw new Error("the project is still importing after 40 tries");
} finally {
  c.close();
}
