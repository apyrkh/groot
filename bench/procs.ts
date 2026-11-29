// S5: lists running groot processes, their roots and process-tree RSS, to spot duplicate servers.
// Usage: bun bench/procs.ts            (readable report)
//        bun bench/procs.ts --json     (one JSON line; append it to a file to keep samples)
// Needs `ps`; the working directories come from /proc (Linux) or one `lsof` call (macOS). Not shipped.
import { execFileSync } from "node:child_process";
import { readFileSync, readlinkSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { type PsRow, parsePs, treeRss } from "../src/runtime/ps";

// A groot process: `groot-mcp/(dist|src)/cli.(js|ts)` in the command, or a bare `groot-mcp` word
// (`.bin/groot-mcp`, `bunx groot-mcp`, `groot-mcp@latest`).
const GROOT =
  /groot-mcp\/(?:dist|src)\/cli\.(?:js|ts)|(?:^|\s)(?:\S*\/\.bin\/)?groot-mcp(?:@\S+)?(?:\s|$)/;
// A relative `src/cli.ts` or `dist/cli.js` (a dev run from a checkout); kept only when its cwd is
// the groot-mcp package.
const RELATIVE = /(?:^|\s)(?:\.\/)?(?:dist|src)\/cli\.(?:js|ts)(?:\s|$)/;
// Processes that only start another one; they are not the client.
const WRAPPER = /(?:^|\/|\s)(?:npm|npx|bunx|sh|bash|zsh|dash)(?:\s|$)|npm-cli|npx-cli|bun x\b/;

const json = process.argv.includes("--json");
const home = homedir();
const short = (p: string) =>
  p === home ? "~" : p.startsWith(`${home}/`) ? `~${p.slice(home.length)}` : p;
const mem = (b: number) =>
  b < 1024 ** 3 ? `${Math.round(b / 1024 ** 2)} MB` : `${(b / 1024 ** 3).toFixed(1)} GB`;

const rows = parsePs(
  execFileSync("ps", ["-A", "-o", "pid=,ppid=,rss=,command="], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  }),
);
const byPid = new Map(rows.map((r) => [r.pid, r]));
const kids = new Map<number, PsRow[]>();
for (const r of rows) kids.set(r.ppid, [...(kids.get(r.ppid) ?? []), r]);

const isGrootDir = (dir: string | undefined): boolean => {
  if (!dir) return false;
  try {
    return JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).name === "groot-mcp";
  } catch {
    return false;
  }
};
const relative = rows.filter(
  (r) => r.pid !== process.pid && !GROOT.test(r.command ?? "") && RELATIVE.test(r.command ?? ""),
);
const relCwd = cwds(relative.map((r) => r.pid));
const relSet = new Set(relative.filter((r) => isGrootDir(relCwd.get(r.pid))).map((r) => r.pid));
const matches = rows.filter(
  (r) => r.pid !== process.pid && (GROOT.test(r.command ?? "") || relSet.has(r.pid)),
);
const matchSet = new Set(matches.map((r) => r.pid));
const hasMatchBelow = (pid: number): boolean =>
  (kids.get(pid) ?? []).some((c) => matchSet.has(c.pid) || hasMatchBelow(c.pid));
const groots = matches.filter((r) => !hasMatchBelow(r.pid));

function cwds(pids: number[]): Map<number, string> {
  const out = new Map<number, string>();
  if (pids.length === 0) return out;
  for (const p of pids) {
    try {
      out.set(p, readlinkSync(`/proc/${p}/cwd`));
    } catch {}
  }
  const missing = pids.filter((p) => !out.has(p));
  if (missing.length === 0) return out;
  let text = "";
  try {
    text = execFileSync("lsof", ["-a", "-d", "cwd", "-p", missing.join(","), "-Fpn"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch (e) {
    // lsof exits 1 when one pid is gone, but still prints the others.
    const partial = (e as { stdout?: unknown }).stdout;
    text = typeof partial === "string" ? partial : "";
  }
  let pid = 0;
  for (const line of text.split("\n")) {
    if (line.startsWith("p")) pid = Number(line.slice(1));
    else if (line.startsWith("n") && pid) out.set(pid, line.slice(1));
  }
  return out;
}

const cmdName = (r: PsRow | undefined) => {
  const first = (r?.command ?? "?").split(/\s+/)[0] ?? "?";
  return basename(first);
};
function serverName(r: PsRow): string {
  const tok = (r.command ?? "").split(/\s+/).find((t) => /language-server|vtsls/.test(t));
  const m = tok && /([\w@.-]*(?:language-server|vtsls)[\w.-]*)/.exec(tok);
  return m?.[1] ?? cmdName(r);
}
function clientOf(r: PsRow): { pid: number; name: string } | null {
  for (let p = byPid.get(r.ppid); p; p = byPid.get(p.ppid)) {
    if (!WRAPPER.test(p.command ?? "") && p.pid > 1) return { pid: p.pid, name: cmdName(p) };
  }
  return null;
}

const servers = groots.flatMap((g) => kids.get(g.pid) ?? []);
const cwdMap = cwds([...groots.map((g) => g.pid), ...servers.map((s) => s.pid)]);

const report = groots.map((g) => ({
  pid: g.pid,
  client: clientOf(g),
  cwd: cwdMap.get(g.pid) ?? "?",
  rssBytes: treeRss(rows, g.pid) ?? 0,
  servers: (kids.get(g.pid) ?? []).map((s) => ({
    pid: s.pid,
    name: serverName(s),
    root: cwdMap.get(s.pid) ?? "?",
    rssBytes: treeRss(rows, s.pid) ?? 0,
  })),
}));

const roots = new Map<string, { servers: number; rssBytes: number }>();
for (const s of report.flatMap((g) => g.servers)) {
  const e = roots.get(s.root) ?? { servers: 0, rssBytes: 0 };
  e.servers++;
  e.rssBytes += s.rssBytes;
  roots.set(s.root, e);
}
// An unknown root ("?") is never a duplicate: its servers may be on different roots.
const rootList = [...roots].map(([root, e]) => ({
  root,
  ...e,
  duplicate: root !== "?" && e.servers >= 2,
}));
const clients = new Map<number, { pid: number; name: string; groot: number }>();
for (const g of report) {
  if (!g.client) continue;
  const e = clients.get(g.client.pid) ?? { ...g.client, groot: 0 };
  e.groot++;
  clients.set(g.client.pid, e);
}
const multi = [...clients.values()].filter((c) => c.groot >= 2);
const totals = {
  groot: report.length,
  servers: servers.length,
  duplicateRoots: rootList.filter((r) => r.duplicate).length,
  rssBytes: report.reduce((n, g) => n + g.rssBytes, 0),
};

if (json) {
  console.log(
    JSON.stringify({
      at: new Date().toISOString(),
      groot: report,
      roots: rootList,
      clients: multi,
      totals,
    }),
  );
} else {
  for (const g of report) {
    const c = g.client ? `${g.client.name} (pid ${g.client.pid})` : "unknown client";
    console.log(`groot pid ${g.pid}  client ${c}  cwd ${short(g.cwd)}  ${mem(g.rssBytes)}`);
    for (const s of g.servers) {
      console.log(`  server pid ${s.pid}  ${s.name}  root ${short(s.root)}  ${mem(s.rssBytes)}`);
    }
    if (g.servers.length === 0) console.log("  no server running");
    console.log("");
  }
  if (rootList.length > 0) console.log("roots:");
  for (const r of rootList) {
    const dup = r.duplicate ? "  DUPLICATE" : "";
    console.log(
      `  ${short(r.root)}  ${r.servers} server${r.servers === 1 ? "" : "s"}  ${mem(r.rssBytes)}${dup}`,
    );
  }
  if (multi.length > 0) console.log("\nclients with 2 or more groot processes:");
  for (const c of multi) console.log(`  ${c.name} (pid ${c.pid}): ${c.groot}`);
  console.log(
    `\ngroot processes: ${totals.groot}, servers: ${totals.servers}, ` +
      `roots with duplicates: ${totals.duplicateRoots}, tree RSS ${mem(totals.rssBytes)}`,
  );
}
