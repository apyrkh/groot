// Ground truth for the noisy find tasks, no model: groot's `refs` command on each symbol, for a
// by-hand review (the reference answers in `ref/` are written from it).
// Usage: bun run build && bun bench/ab/truth.ts <hono-get|hono-static>
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { extname, join } from "node:path";
import { answerOf, repoRoot, runGroot } from "../groot";

const cache = join(repoRoot, "bench/.cache");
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
const cwd = join(cache, t.repo);
if (!existsSync(cwd))
  throw new Error(`${t.repo} clone missing in bench/.cache (see bench/README.md)`);
const command = `refs ${t.symbol} ${t.file}:${t.line} --limit 200 --snippets`;

/** A cold call on a large repo may end with the "still loading" note: try a few times. */
async function answer(line: string): Promise<string> {
  for (let i = 1; i < 5; i++) {
    const r = await runGroot(cwd, line);
    if (r.code !== null && r.code !== 1 && !r.stdout.includes("was still loading after"))
      return r.stdout;
  }
  return answerOf(cwd, line);
}

let all = await answer(command);
// More than one page (limit max 200): fetch the rest by offset.
for (let page = all; ;) {
  const next = /→ --offset (\d+)/.exec(page)?.[1];
  if (!next) break;
  page = await answer(`${command} --offset ${next}`);
  all += `\n${page}`;
}
console.log(all);
printUnlisted(t, all);
