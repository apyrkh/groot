// Starts the given command as an MCP server, lists tools, runs one `def` and one `outline` of a
// structure-only file.
import { spawn } from "node:child_process";

const [cmd, ...args] = process.argv.slice(2);
const p = spawn(cmd, args, { stdio: ["pipe", "pipe", "inherit"] });
p.once("exit", (c) => {
  if (!done) {
    console.error("server exited early, code", c);
    process.exit(1);
  }
});
let done = false;
let buf = "";
const waiters = new Map();
p.stdout.setEncoding("utf8");
p.stdout.on("data", (c) => {
  buf += c;
  for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) {
    const m = JSON.parse(buf.slice(0, i));
    buf = buf.slice(i + 1);
    waiters.get(m.id)?.(m);
  }
});
let id = 0;
const rpc = (method, params) =>
  new Promise((res, rej) => {
    const n = ++id;
    const t = setTimeout(() => rej(new Error(`timeout ${method}`)), 240_000);
    waiters.set(n, (m) => {
      clearTimeout(t);
      res(m);
    });
    p.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: n, method, params })}\n`);
  });
const t0 = Date.now();
const init = await rpc("initialize", {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "smoke", version: "0" },
});
console.log(
  "initialize ok in",
  Date.now() - t0,
  "ms:",
  init.result.serverInfo.name,
  init.result.serverInfo.version,
);
p.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
const tools = (await rpc("tools/list", {})).result.tools.map((t) => t.name);
console.log("tools:", tools.join(", "));
const r = await rpc("tools/call", {
  name: "groot",
  arguments: { command: "def add src/index.ts:3 --no-body" },
});
console.log("definition:", r.result.content[0].text.split("\n")[0]);
// A structure-only file: the parser's WASM and a bundled grammar are found in the install.
const s = await rpc("tools/call", {
  name: "groot",
  arguments: { command: "outline tsconfig.json" },
});
console.log("structure:", s.result.content[0].text.split("\n").slice(0, 2).join(" | "));
done = true;
p.stdin.end();
const code = await new Promise((r) => p.once("exit", r));
console.log("exit code", code);
if (
  tools.join(",") !== "groot,groot_status" ||
  code !== 0 ||
  !r.result.content[0].text.startsWith("add") ||
  !s.result.content[0].text.includes("compilerOptions")
)
  process.exit(1);
