// S13 (code-map-spike): a spike-only MCP proxy for the A/B map arm. It starts groot as shipped
// (`node <groot cli>`), passes every message through, and adds one tool, `code_map`, answered here
// from spikes/s13/map.ts. So the agent sees `mcp__groot__code_map` next to groot's own tools.
// Throwaway; not in src/. Usage (in an MCP config): bun spikes/s13/server.ts <path to dist/cli.js>
// Messages are newline-delimited JSON-RPC (the MCP stdio transport).
import { spawn } from "node:child_process";
import { isAbsolute, relative, resolve } from "node:path";
import { createInterface } from "node:readline";
import { mapFolder, render } from "./map.ts";

const cli = process.argv[2];
if (!cli) throw new Error("usage: server.ts <groot dist/cli.js>");
const root = process.cwd();

const TOOL = {
  name: "code_map",
  description:
    "Map of a folder or the repo: files by folder, top-level symbols with signatures and lines, inside a token budget. Call it first to see where things are.",
  inputSchema: {
    type: "object",
    properties: {
      path: { type: "string", description: "Folder, workspace-relative. Default: the repo" },
      budget: { type: "number", description: "Max tokens. Default 5000" },
    },
    additionalProperties: false,
  },
};
const GUIDE_LINE =
  "- To see what a folder or the repo holds, call code_map before listing or reading files.";

const child = spawn("node", [cli], { stdio: ["pipe", "pipe", "inherit"], env: process.env });
const pending = new Map<string | number, string>(); // id -> method, for requests we forward
const send = (m: unknown) => process.stdout.write(`${JSON.stringify(m)}\n`);

createInterface({ input: child.stdout }).on("line", (line) => {
  let m: { id?: string | number; result?: Record<string, unknown> };
  try {
    m = JSON.parse(line);
  } catch {
    process.stdout.write(`${line}\n`);
    return;
  }
  const method = m.id !== undefined ? pending.get(m.id) : undefined;
  if (method) pending.delete(m.id as string | number);
  if (method === "tools/list" && m.result && Array.isArray(m.result.tools)) {
    m.result.tools = [TOOL, ...(m.result.tools as unknown[])];
  }
  if (method === "initialize" && m.result && typeof m.result.instructions === "string") {
    const ins = m.result.instructions as string;
    // Put the map line first in groot's own list of hints.
    m.result.instructions = ins.replace(/^(- )/m, `${GUIDE_LINE}\n$1`);
  }
  send(m);
});

async function codeMap(id: string | number, args: { path?: string; budget?: number }) {
  try {
    const raw = args.path ?? "";
    const dir = (isAbsolute(raw) ? relative(root, raw) : raw).replace(/^\.\/?/, "").replace(/\/$/, "");
    const abs = resolve(root, dir);
    if (!abs.startsWith(root)) throw new Error("path is outside the workspace");
    const files = await mapFolder(root, dir);
    if (files.length === 0) throw new Error(`no source files in ${dir || "the repo"}`);
    const r = render(files, Math.max(500, Math.min(args.budget ?? 5000, 20000)), `map of ${dir || "the repo"}`);
    send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: r.text }] } });
  } catch (e) {
    send({
      jsonrpc: "2.0",
      id,
      result: { content: [{ type: "text", text: `code_map: ${(e as Error).message}` }], isError: true },
    });
  }
}

createInterface({ input: process.stdin }).on("line", (line) => {
  let m: { id?: string | number; method?: string; params?: { name?: string; arguments?: object } };
  try {
    m = JSON.parse(line);
  } catch {
    child.stdin.write(`${line}\n`);
    return;
  }
  if (m.method === "tools/call" && m.params?.name === TOOL.name && m.id !== undefined) {
    void codeMap(m.id, (m.params.arguments ?? {}) as { path?: string; budget?: number });
    return;
  }
  if (m.id !== undefined && m.method) pending.set(m.id, m.method);
  child.stdin.write(`${line}\n`);
});
process.stdin.on("end", () => child.stdin.end());
child.on("exit", (code) => process.exit(code ?? 0));
