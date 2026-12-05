// Ground truth for the noisy find tasks, no model: groot's `refs` command on each symbol, for a
// by-hand review (the reference answers in `ref/` are written from it).
// Usage: bun run build && bun bench/ab/truth.ts <hono-get|hono-static>
import { spawnSync } from "node:child_process";
import { extname, join } from "node:path";
import { repoRoot, startClient } from "../client";

const cache = join(repoRoot, "spikes/.cache");
const TARGETS: Record<string, { repo: string; file: string; line: number; symbol: string }> = {
  "hono-get": { repo: "hono", file: "src/context.ts", line: 576, symbol: "get" },
  "hono-static": {
    repo: "hono",
    file: "src/middleware/serve-static/index.ts",
    line: 38,
    symbol: "serveStatic",
  },
};

/** Word matches of the symbol that are not among the refs: for by-hand review (a server can miss some). */
function printUnlisted(
  t: { repo: string; file: string; line: number; symbol: string },
  refsOut: string,
): void {
  // The refs leave out the declaration itself.
  const listed = new Set<string>([`${t.file}:${t.line}`]);
  let file = "";
  for (const l of refsOut.split("\n")) {
    const m = /^\s+(\d+):\d+/.exec(l);
    if (m) listed.add(`${file}:${m[1]}`);
    else if (/^\S/.test(l)) file = l.trim();
  }
  const rg = spawnSync(
    "rg",
    ["-nw", "--no-heading", "-g", `*${extname(t.file)}`, "--", t.symbol, "."],
    { cwd: join(cache, t.repo), encoding: "utf8", maxBuffer: 1 << 28 },
  );
  if (rg.error) throw new Error(`rg failed (is ripgrep installed?): ${rg.error.message}`);
  const rest = rg.stdout
    .split("\n")
    .filter((l) => l && !listed.has(/^\.\/(.+?:\d+):/.exec(l)?.[1] ?? l));
  console.log(
    `\n== Text mentions of "${t.symbol}" NOT among the refs (${rest.length}), for review ==`,
  );
  for (const l of rest) console.log(l.slice(0, 200));
}

const id = process.argv[2] ?? "";
const t = TARGETS[id];
if (!t) throw new Error(`usage: truth.ts <${Object.keys(TARGETS).join("|")}>`);
const c = await startClient(join(cache, t.repo), "node");
try {
  const command = `refs ${t.symbol} ${t.file}:${t.line} --limit 200 --snippets`;
  let done = false;
  for (let i = 0; i < 40 && !done; i++) {
    const out = await c.call("groot", { command }, 120_000);
    if (/is importing the project/.test(out)) {
      await new Promise((r) => setTimeout(r, 5_000));
      continue;
    }
    // A partial answer: each repeat loads more files.
    if (/repeat the command to load them/.test(out)) continue;
    // More than one page (limit max 200): fetch the rest by offset.
    let all = out;
    for (let page = out; ; ) {
      const next = /→ --offset (\d+)/.exec(page)?.[1];
      if (!next) break;
      page = await c.call("groot", { command: `${command} --offset ${next}` }, 120_000);
      all += `\n${page}`;
    }
    console.log(all);
    printUnlisted(t, all);
    done = true;
  }
  if (!done) throw new Error("the project is still importing or partial after 40 tries");
} finally {
  c.close();
}
