// S3: stdio framing parity of Bun.spawn vs node:child_process. Run under Bun or Node (Node >= 22.18).
//   bun s3-runtime-parity.ts <bun-spawn|node-cp> [runs=20]   -> results/s3-<runtime>-<backend>.json
//   bun s3-runtime-parity.ts all [runs=20]                   -> runs the 3 combos, then compares digests
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { type Backend, FrameReader, frame, spawnChild } from "./lib/spawn.ts";

const here = import.meta.dirname;
const isBun = typeof (globalThis as any).Bun !== "undefined";
const runtime = isBun ? "bun" : "node";
const arg = process.argv[2] ?? "all";
const RUNS = Number(process.argv[3] ?? 20);
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex").slice(0, 16);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const withTimeout = <T,>(p: Promise<T>, ms: number, what: string) =>
  Promise.race([p, sleep(ms).then(() => { throw new Error(`timeout: ${what}`); })]);
const ps = (pid: number) => { try { return execFileSync("ps", ["-p", String(pid), "-o", "stat="], { encoding: "utf8" }).trim(); } catch { return ""; } };
const childrenOf = (pid: number): number[] => {
  const rows = execFileSync("ps", ["-axo", "pid=,ppid="], { encoding: "utf8" }).trim().split("\n").map((l) => l.trim().split(/\s+/).map(Number) as [number, number]);
  const out: number[] = [];
  const stack = [pid];
  while (stack.length) { const p = stack.pop()!; for (const [c, pp] of rows) if (pp === p) { out.push(c); stack.push(c); } }
  return out;
};

/** Text with ASCII, 2-, 3- and 4-byte UTF-8 characters, repeated to about `bytes`. */
const makeText = (bytes: number) => "aé€😀 line\n".repeat(Math.ceil(bytes / 14));

class Conn {
  reader = new FrameReader();
  child;
  private seen = 0;
  constructor(backend: Backend, cmd: string[], cwd: string, env: Record<string, string> = {}) {
    this.child = spawnChild(backend, cmd, cwd, env, (c) => this.reader.push(c));
  }
  async send(obj: unknown, splits?: number[]) {
    const f = frame(Buffer.from(JSON.stringify(obj), "utf8"));
    await this.sendRaw(f, splits);
  }
  async sendRaw(f: Uint8Array, splits?: number[]) {
    if (!splits) return this.child.write(f);
    let last = 0;
    for (const s of [...splits, f.length]) { await this.child.write(f.subarray(last, s)); await sleep(2); last = s; }
  }
  async nextFrames(n: number, ms = 30_000): Promise<Buffer[]> {
    const end = Date.now() + ms;
    while (this.reader.frames.length - this.seen < n) {
      if (Date.now() > end) throw new Error(`timeout waiting for ${n} frames (got ${this.reader.frames.length - this.seen})`);
      await sleep(1);
    }
    const out = this.reader.frames.slice(this.seen, this.seen + n);
    this.seen += n;
    return out;
  }
}

type CaseResult = { name: string; ok: boolean; digest: string; ms: number; error?: string };

async function timed(name: string, fn: () => Promise<string>): Promise<CaseResult> {
  const t = performance.now();
  try {
    const digest = await fn();
    return { name, ok: true, digest, ms: Math.round((performance.now() - t) * 10) / 10 };
  } catch (e) {
    return { name, ok: false, digest: "", ms: Math.round(performance.now() - t), error: String(e) };
  }
}

async function echoRound(backend: Backend, env: Record<string, string>, fn: (c: Conn) => Promise<string>) {
  const c = new Conn(backend, [isBun ? "bun" : "node", join(here, "s3", "echo-server.mjs")], here, env);
  try {
    return await fn(c);
  } finally {
    c.child.kill("SIGKILL");
    await c.child.exited;
  }
}

async function echoCases(backend: Backend): Promise<CaseResult[]> {
  const res: CaseResult[] = [];
  for (const [label, bytes] of [["1KB", 1024], ["64KB", 65536], ["1MB", 2 ** 20], ["10MB", 10 * 2 ** 20]] as const) {
    res.push(await timed(`echo/didChange-${label}`, () => echoRound(backend, {}, async (c) => {
      const msg = { jsonrpc: "2.0", method: "textDocument/didChange", params: { text: makeText(bytes) } };
      const body = Buffer.from(JSON.stringify(msg));
      await c.send(msg);
      const [r] = await c.nextFrames(1);
      if (Buffer.compare(r!, body) !== 0) throw new Error("body mismatch");
      return sha(r!);
    })));
  }
  res.push(await timed("echo/200-in-flight", () => echoRound(backend, {}, async (c) => {
    const bodies: Buffer[] = [];
    for (let i = 1; i <= 200; i++) {
      const m = { jsonrpc: "2.0", id: i, method: "textDocument/definition", params: { n: i, pad: makeText(150) } };
      bodies.push(Buffer.from(JSON.stringify(m)));
      void c.send(m);
    }
    const got = await c.nextFrames(200);
    got.forEach((g, i) => { if (Buffer.compare(g, bodies[i]!) !== 0) throw new Error(`reorder/mismatch at ${i}`); });
    return sha(Buffer.concat(got));
  })));
  res.push(await timed("echo/split-header-and-utf8", () => echoRound(backend, {}, async (c) => {
    const msg = { jsonrpc: "2.0", method: "x", params: { s: "ab€😀é" } };
    const body = Buffer.from(JSON.stringify(msg));
    const f = frame(body);
    const hdrEnd = f.indexOf("\r\n\r\n");
    const euro = f.indexOf(Buffer.from("€")) ;
    const emoji = f.indexOf(Buffer.from("😀"));
    // split inside "Content-Length", inside the CRLFCRLF, inside a 3-byte and a 4-byte character
    await c.sendRaw(f, [5, hdrEnd + 2, euro + 1, euro + 2, emoji + 2]);
    const [r] = await c.nextFrames(1);
    if (Buffer.compare(r!, body) !== 0) throw new Error("body mismatch");
    return sha(r!);
  })));
  res.push(await timed("echo/split-reply-1-13-byte-chunks", () => echoRound(backend, { ECHO_SPLIT: "1" }, async (c) => {
    const msgs = Array.from({ length: 20 }, (_, i) => ({ jsonrpc: "2.0", id: i, method: "m", params: { s: makeText(300) } }));
    for (const m of msgs) await c.send(m);
    const got = await c.nextFrames(20);
    got.forEach((g, i) => { if (Buffer.compare(g, Buffer.from(JSON.stringify(msgs[i]))) !== 0) throw new Error(`mismatch at ${i}`); });
    return sha(Buffer.concat(got));
  })));
  res.push(await timed("echo/heavy-stderr-5MB-x20", () => echoRound(backend, { ECHO_STDERR: String(5 * 2 ** 20) }, async (c) => {
    const msgs = Array.from({ length: 20 }, (_, i) => ({ jsonrpc: "2.0", id: i, method: "m", params: { s: makeText(2000) } }));
    for (const m of msgs) await c.send(m);
    const got = await c.nextFrames(20);
    got.forEach((g, i) => { if (Buffer.compare(g, Buffer.from(JSON.stringify(msgs[i]))) !== 0) throw new Error(`mismatch at ${i}`); });
    await sleep(50);
    if (c.child.stderrBytes() < 20 * 5 * 2 ** 20 * 0.99) throw new Error(`stderr bytes lost: ${c.child.stderrBytes()}`);
    return sha(Buffer.concat(got));
  })));
  res.push(await timed("echo/shutdown-exit-clean", () => echoRound(backend, {}, async (c) => {
    await c.send({ jsonrpc: "2.0", id: 1, method: "shutdown" });
    const [r] = await c.nextFrames(1);
    await c.send({ jsonrpc: "2.0", method: "exit" });
    const code = await withTimeout(c.child.exited, 3000, "exit");
    if (code !== 0) throw new Error(`exit code ${code}`);
    if (ps(c.child.pid) !== "") throw new Error("zombie/process left");
    return sha(r!);
  })));
  for (const sig of ["SIGTERM", "SIGKILL"]) {
    res.push(await timed(`echo/kill-${sig}`, async () => {
      const c = new Conn(backend, [isBun ? "bun" : "node", join(here, "s3", "echo-server.mjs")], here);
      await c.send({ jsonrpc: "2.0", id: 1, method: "ping" });
      await c.nextFrames(1);
      c.child.kill(sig);
      await withTimeout(c.child.exited, 3000, "exit after kill");
      await sleep(20);
      if (ps(c.child.pid) !== "") throw new Error("zombie/process left");
      return "killed";
    }));
  }
  return res;
}

// --- real ts-ls on a small fixture ---
const FIX = join(here, ".cache", "s3-fixture");
function ensureFixture() {
  const w = writeFileSync;
  mkdirSync(join(FIX, "src"), { recursive: true });
  w(join(FIX, "package.json"), '{"name":"s3fix","private":true}');
  w(join(FIX, "tsconfig.json"), '{"compilerOptions":{"strict":true,"module":"esnext","moduleResolution":"bundler"},"include":["src"]}');
  w(join(FIX, "src", "a.ts"), "export function hello(n: number) { return n + 1; }\n");
  w(join(FIX, "src", "b.ts"), 'import { hello } from "./a";\nexport const x = hello(1);\n');
}

async function tslsCases(backend: Backend): Promise<CaseResult[]> {
  ensureFixture();
  const root = FIX;
  const uri = (f: string) => pathToFileURL(join(root, f)).href;
  const bText = readFileSync(join(root, "src", "b.ts"), "utf8");
  const bin = join(here, "node_modules", ".bin", "typescript-language-server");
  const c = new Conn(backend, [bin, "--stdio"], root);
  const out: CaseResult[] = [];
  let nextId = 1;
  const reqId = () => nextId++;
  const respByIds = new Map<number, Buffer>();
  const waitResp = async (id: number, ms = 60_000) => {
    const end = Date.now() + ms;
    for (;;) {
      for (const f of c.reader.frames) {
        if (f.length < 2000 || true) {
          // cheap id check without parsing 10 MB bodies: parse only small frames
          if (f.length < 100_000) {
            const j = JSON.parse(f.toString("utf8"));
            if (j.id === id && j.method === undefined) { respByIds.set(id, f); return j; }
          }
        }
      }
      if (Date.now() > end) throw new Error(`timeout response ${id}`);
      await sleep(2);
    }
  };
  const ask = async (method: string, params: unknown) => { const id = reqId(); await c.send({ jsonrpc: "2.0", id, method, params }); return waitResp(id); };
  const defOk = (j: any) => Array.isArray(j.result) && j.result.some((l: any) => fileURLToPath(l.uri) === join(root, "src", "a.ts") && l.range.start.line === 0);
  try {
    // server-initiated requests need replies, so answer them in the background
    let replied = 0;
    const answerer = setInterval(() => {
      for (; replied < c.reader.frames.length; replied++) {
        const f = c.reader.frames[replied]!;
        if (f.length > 100_000) continue;
        const j = JSON.parse(f.toString("utf8"));
        if (j.method && j.id !== undefined) void c.send({ jsonrpc: "2.0", id: j.id, result: j.method === "workspace/configuration" ? j.params.items.map(() => null) : null });
      }
    }, 5);
    await ask("initialize", { processId: process.pid, rootUri: uri(""), workspaceFolders: [{ uri: uri(""), name: "r" }], capabilities: { workspace: { configuration: true, workspaceFolders: true }, window: { workDoneProgress: true } }, initializationOptions: { hostInfo: "groot-mcp" } });
    await c.send({ jsonrpc: "2.0", method: "initialized", params: {} });
    await c.send({ jsonrpc: "2.0", method: "textDocument/didOpen", params: { textDocument: { uri: uri("src/b.ts"), languageId: "typescript", version: 1, text: bText } } });
    out.push(await timed("tsls/first-definition", async () => {
      for (let i = 0; i < 400; i++) { const j = await ask("textDocument/definition", { textDocument: { uri: uri("src/b.ts") }, position: { line: 1, character: 18 } }); if (defOk(j)) return sha(Buffer.from(JSON.stringify(j.result))); if (process.env.S3_DEBUG && i === 300) console.error(JSON.stringify(j).slice(0, 300)); await sleep(50); }
      throw new Error("no correct definition");
    }));
    let version = 1;
    for (const [label, bytes] of [["1KB", 1024], ["64KB", 65536], ["1MB", 2 ** 20], ["10MB", 10 * 2 ** 20]] as const) {
      out.push(await timed(`tsls/didChange-${label}-then-definition`, async () => {
        version++;
        const text = `${bText}/*${makeText(bytes)}*/\n`;
        await c.send({ jsonrpc: "2.0", method: "textDocument/didChange", params: { textDocument: { uri: uri("src/b.ts"), version }, contentChanges: [{ text }] } });
        const j = await withTimeout(ask("textDocument/definition", { textDocument: { uri: uri("src/b.ts") }, position: { line: 1, character: 18 } }), 60_000, "def after change");
        if (!defOk(j)) throw new Error("definition wrong after change");
        return sha(Buffer.from(JSON.stringify(j.result)));
      }));
    }
    out.push(await timed("tsls/200-in-flight-definitions", async () => {
      await c.send({ jsonrpc: "2.0", method: "textDocument/didChange", params: { textDocument: { uri: uri("src/b.ts"), version: ++version }, contentChanges: [{ text: bText }] } });
      const ids: number[] = [];
      for (let i = 0; i < 200; i++) { const id = reqId(); ids.push(id); void c.send({ jsonrpc: "2.0", id, method: "textDocument/definition", params: { textDocument: { uri: uri("src/b.ts") }, position: { line: 1, character: 18 } } }); }
      const results = await Promise.all(ids.map((id) => waitResp(id)));
      if (!results.every(defOk)) throw new Error("some definitions wrong");
      return sha(Buffer.from(JSON.stringify(results.map((r) => r.result))));
    }));
    clearInterval(answerer);
    out.push(await timed("tsls/shutdown-exit-no-zombies", async () => {
      const kids = childrenOf(c.child.pid);
      await ask("shutdown", null);
      await c.send({ jsonrpc: "2.0", method: "exit" });
      const code = await withTimeout(c.child.exited, 5000, "exit");
      await sleep(300);
      const left = [c.child.pid, ...kids].filter((p) => ps(p) !== "");
      if (left.length) throw new Error(`processes left: ${left.join(",")}`);
      return `exit=${code},children=${kids.length > 0}`;
    }));
  } catch (e) {
    out.push({ name: "tsls/setup", ok: false, digest: "", ms: 0, error: String(e) });
    c.child.kill("SIGKILL");
  }
  return out;
}

async function runCombo(backend: Backend) {
  const runs: Record<string, CaseResult[]> = { echo: [], tsls: [] };
  const all: { run: number; target: string; cases: CaseResult[] }[] = [];
  for (let i = 0; i < RUNS; i++) {
    const e = await echoCases(backend);
    const t = await tslsCases(backend);
    all.push({ run: i, target: "echo", cases: e }, { run: i, target: "tsls", cases: t });
    console.error(runtime, backend, i, "echo fail", e.filter((c) => !c.ok).map((c) => c.name).join(",") || "-", "tsls fail", t.filter((c) => !c.ok).map((c) => c.name).join(",") || "-");
  }
  void runs;
  const file = join(here, "results", `s3-${runtime}-${backend}.json`);
  writeFileSync(file, `${JSON.stringify({ date: new Date().toISOString(), runtime, version: isBun ? (globalThis as any).Bun.version : process.version, backend, runs: RUNS, results: all }, null, 1)}\n`);
}

function compare() {
  const combos = [["bun", "bun-spawn"], ["node", "node-cp"], ["bun", "node-cp"]] as const;
  const data = combos.map(([r, b]) => JSON.parse(readFileSync(join(here, "results", `s3-${r}-${b}.json`), "utf8")));
  const summary: any = { date: new Date().toISOString(), combos: combos.map(([r, b]) => `${r}/${b}`), cases: {} };
  const names = new Set<string>();
  for (const d of data) for (const r of d.results) for (const c of r.cases) names.add(`${r.target}:${c.name}`);
  for (const n of names) {
    const row: any = { combos: {} };
    const digests = new Set<string>();
    data.forEach((d, i) => {
      const cs = d.results.flatMap((r: any) => r.cases).filter((c: any) => `${d.results.find((r: any) => r.cases.includes(c)).target}:${c.name}` === n);
      const ok = cs.filter((c: any) => c.ok);
      const ms = ok.map((c: any) => c.ms).sort((a: number, b: number) => a - b);
      for (const c of ok) digests.add(c.digest);
      row.combos[summary.combos[i]] = { runs: cs.length, ok: ok.length, medianMs: ms.length ? ms[ms.length >> 1] : null, errors: [...new Set(cs.filter((c: any) => !c.ok).map((c: any) => c.error))].slice(0, 2) };
    });
    row.digestsIdentical = digests.size <= 1;
    const med = Object.values(row.combos).map((c: any) => c.medianMs).filter((m) => m != null) as number[];
    row.latencyRatioMaxOverMin = med.length > 1 ? Math.round((Math.max(...med) / Math.max(Math.min(...med), 0.1)) * 100) / 100 : null;
    summary.cases[n] = row;
  }
  writeFileSync(join(here, "results", "s3-summary.json"), `${JSON.stringify(summary, null, 1)}\n`);
  const bad = Object.entries(summary.cases).filter(([, r]: any) => !r.digestsIdentical || Object.values(r.combos).some((c: any) => c.ok !== c.runs));
  console.error("cases", names.size, "not clean:", bad.map(([n]) => n));
}

if (arg === "all") {
  for (const [rt, b] of [["bun", "bun-spawn"], ["node", "node-cp"], ["bun", "node-cp"]] as const) {
    execFileSync(rt, [join(here, "s3-runtime-parity.ts"), b, String(RUNS)], { stdio: "inherit" });
  }
  compare();
} else {
  await runCombo(arg as Backend);
}
