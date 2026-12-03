// Throwaway minimal LSP client for spikes. Runs on Bun and Node (node:child_process only).
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { pathToFileURL } from "node:url";

export interface LogEntry {
  t: number; // ms since spawn
  dir: "in" | "out";
  method?: string;
  id?: number | string;
  note?: string;
}

export type Json = any;

export interface ClientOptions {
  cmd: string;
  args: string[];
  cwd: string;
  rootDir: string;
  initializationOptions?: Json;
  // Answers for workspace/configuration, by section name.
  configuration?: Record<string, Json>;
  env?: Record<string, string>;
  /** Declare textDocument.diagnostic (pull diagnostics) in the client capabilities. */
  pullDiagnostics?: boolean;
}

export const CAPABILITIES: Json = {
  general: { positionEncodings: ["utf-16"] },
  workspace: { workspaceFolders: true, configuration: true, applyEdit: true, didChangeConfiguration: {} },
  window: { workDoneProgress: true },
  textDocument: {
    synchronization: { didSave: false, dynamicRegistration: false },
    definition: { linkSupport: false },
    references: {},
    rename: { prepareSupport: true },
    hover: { contentFormat: ["plaintext", "markdown"] },
    publishDiagnostics: { versionSupport: true },
  },
};

export class LspClient {
  proc: ChildProcess;
  t0 = performance.now();
  log: LogEntry[] = [];
  stderrBytes = 0;
  versionLogs: string[] = [];
  private buf = Buffer.alloc(0);
  private nextId = 1;
  private pending = new Map<number, (r: Json) => void>();
  private waiters: ((m: Json) => void)[] = [];
  private listeners: ((m: Json, t: number) => void)[] = [];
  /** Raw `initialize` result (server capabilities and serverInfo). */
  initializeResult: Json = null;
  exited: Promise<number | null>;

  constructor(private opts: ClientOptions) {
    this.proc = spawn(opts.cmd, opts.args, {
      cwd: opts.cwd,
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, ...opts.env },
    });
    this.proc.stdout!.on("data", (c: Buffer) => this.onData(c));
    this.proc.stderr!.on("data", (c: Buffer) => {
      this.stderrBytes += c.length;
    });
    this.proc.stdin!.on("error", () => {});
    this.exited = new Promise((res) => this.proc.on("exit", (code) => res(code)));
  }

  now() {
    return performance.now() - this.t0;
  }

  private onData(chunk: Buffer) {
    this.buf = Buffer.concat([this.buf, chunk]);
    for (;;) {
      const sep = this.buf.indexOf("\r\n\r\n");
      if (sep < 0) return;
      const m = /Content-Length: (\d+)/i.exec(this.buf.subarray(0, sep).toString("ascii"));
      if (!m) throw new Error("bad header");
      const len = Number(m[1]);
      if (this.buf.length < sep + 4 + len) return;
      const body = this.buf.subarray(sep + 4, sep + 4 + len).toString("utf8");
      this.buf = this.buf.subarray(sep + 4 + len);
      this.onMessage(JSON.parse(body));
    }
  }

  private onMessage(msg: Json) {
    const t = this.now();
    if (msg.method === undefined) {
      this.log.push({ t, dir: "in", id: msg.id, note: "response" });
      this.pending.get(msg.id)?.(msg);
      this.pending.delete(msg.id);
      return;
    }
    const entry: LogEntry = { t, dir: "in", method: msg.method };
    if (msg.id !== undefined) entry.id = msg.id;
    if (msg.method === "$/progress") entry.note = msg.params?.value?.kind;
    if (msg.method === "textDocument/publishDiagnostics") entry.note = msg.params?.uri;
    if (msg.method === "$/typescriptVersion") entry.note = JSON.stringify(msg.params);
    if (msg.method === "window/logMessage" || msg.method === "window/showMessage") {
      const text = String(msg.params?.message ?? "");
      if (/version|tsdk|typescript\b.*(workspace|bundled)|using/i.test(text) && this.versionLogs.length < 6) this.versionLogs.push(text.slice(0, 200));
    }
    this.log.push(entry);
    if (msg.id !== undefined) this.reply(msg);
    for (const l of this.listeners) l(msg, t);
    for (const w of this.waiters.splice(0)) w(msg);
  }

  private reply(msg: Json) {
    let result: Json = null;
    if (msg.method === "workspace/configuration") {
      const cfg = this.opts.configuration ?? {};
      result = msg.params.items.map((i: Json) => cfg[i.section] ?? null);
    } else if (msg.method === "workspace/workspaceFolders") {
      result = [{ uri: pathToFileURL(this.opts.rootDir).href, name: "root" }];
    } else if (msg.method === "workspace/applyEdit") {
      result = { applied: true };
    }
    this.send({ jsonrpc: "2.0", id: msg.id, result });
  }

  private send(obj: Json) {
    const body = Buffer.from(JSON.stringify(obj), "utf8");
    this.proc.stdin!.write(Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]));
  }

  request(method: string, params: Json): Promise<Json> {
    const id = this.nextId++;
    this.log.push({ t: this.now(), dir: "out", method, id });
    return new Promise((res) => {
      this.pending.set(id, res);
      this.send({ jsonrpc: "2.0", id, method, params });
    });
  }

  notify(method: string, params: Json) {
    this.log.push({ t: this.now(), dir: "out", method });
    this.send({ jsonrpc: "2.0", method, params });
  }

  /** Persistent listener for every server request or notification. */
  onNotification(fn: (m: Json, t: number) => void) {
    this.listeners.push(fn);
  }

  /** Resolve on the next server notification matching the predicate. */
  onceMessage(pred: (m: Json) => boolean): Promise<Json> {
    return new Promise((res) => {
      const w = (m: Json) => (pred(m) ? res(m) : this.waiters.push(w));
      this.waiters.push(w);
    });
  }

  async initialize(): Promise<number> {
    const rootUri = pathToFileURL(this.opts.rootDir).href;
    const r = await this.request("initialize", {
      processId: process.pid,
      rootUri,
      workspaceFolders: [{ uri: rootUri, name: "root" }],
      capabilities: this.opts.pullDiagnostics
        ? { ...CAPABILITIES, textDocument: { ...CAPABILITIES.textDocument, diagnostic: { dynamicRegistration: false } } }
        : CAPABILITIES,
      initializationOptions: this.opts.initializationOptions,
    });
    this.initializeResult = r.result ?? null;
    this.notify("initialized", {});
    if (this.opts.configuration) {
      this.notify("workspace/didChangeConfiguration", { settings: this.opts.configuration });
    }
    return r.result ? this.now() : -1;
  }

  didOpen(uri: string, text: string, version = 1) {
    this.notify("textDocument/didOpen", {
      textDocument: { uri, languageId: "typescript", version, text },
    });
  }

  def(uri: string, line: number, character: number) {
    return this.request("textDocument/definition", {
      textDocument: { uri },
      position: { line, character },
    });
  }

  refs(uri: string, line: number, character: number) {
    return this.request("textDocument/references", {
      textDocument: { uri },
      position: { line, character },
      context: { includeDeclaration: true },
    });
  }

  rename(uri: string, line: number, character: number, newName: string) {
    return this.request("textDocument/rename", {
      textDocument: { uri },
      position: { line, character },
      newName,
    });
  }

  prepareRename(uri: string, line: number, character: number) {
    return this.request("textDocument/prepareRename", { textDocument: { uri }, position: { line, character } });
  }

  hover(uri: string, line: number, character: number) {
    return this.request("textDocument/hover", { textDocument: { uri }, position: { line, character } });
  }

  pullDiagnostics(uri: string) {
    return this.request("textDocument/diagnostic", { textDocument: { uri } });
  }

  rssKb(): number {
    return processTreeRssKb(this.proc.pid!);
  }

  async shutdown() {
    try {
      await Promise.race([this.request("shutdown", undefined), new Promise((r) => setTimeout(r, 3000))]);
      this.notify("exit", undefined);
    } catch {}
    const code = await Promise.race([this.exited, new Promise((r) => setTimeout(() => r("timeout"), 3000))]);
    if (code === "timeout") this.proc.kill("SIGKILL");
  }
}

/** Sum of RSS (KB) of a process and all its descendants, using ps. */
export function processTreeRssKb(rootPid: number): number {
  const out = execFileSync("ps", ["-axo", "pid=,ppid=,rss="], { encoding: "utf8" });
  const rows = out
    .trim()
    .split("\n")
    .map((l) => l.trim().split(/\s+/).map(Number) as [number, number, number]);
  const kids = new Map<number, number[]>();
  const rss = new Map<number, number>();
  for (const [pid, ppid, r] of rows) {
    rss.set(pid, r);
    kids.set(ppid, [...(kids.get(ppid) ?? []), pid]);
  }
  let total = 0;
  const stack = [rootPid];
  while (stack.length) {
    const p = stack.pop()!;
    total += rss.get(p) ?? 0;
    stack.push(...(kids.get(p) ?? []));
  }
  return total;
}

export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
