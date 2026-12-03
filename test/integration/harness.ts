// Runtime-parity harness. Bundled with `bun build --target node` and run under bun and node.
// It prints one JSON line per case on stdout: { runtime, case, ok, ms, detail? }.
// Env: GROOT_HARNESS_FAKE_SERVER (fake server script), GROOT_HARNESS_FIXTURE (a copy of the
// single-package fixture), GROOT_HARNESS_FIXTURE_TS7 (a copy with TypeScript 7, for tsgo).
import { execFileSync } from "node:child_process";
import { appendFileSync, utimesSync } from "node:fs";
import { ProviderRegistry } from "../../src/core/registry";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import type { LanguageProvider } from "../../src/providers/types";
import { detectRuntime } from "../../src/runtime";
import { createFakeProvider } from "../fake-lsp/provider";

const runtime = { ...detectRuntime() };
const quietRuntime = { ...runtime, writeStderr: () => {} };
const logger = createLogger(quietRuntime, "error");
const fakeServer = process.env.GROOT_HARNESS_FAKE_SERVER as string;
const fixture = process.env.GROOT_HARNESS_FIXTURE as string;
const fixture7 = process.env.GROOT_HARNESS_FIXTURE_TS7 as string;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function descendants(pid: number): number[] {
  const rows = execFileSync("ps", ["-axo", "pid=,ppid="], { encoding: "utf8" })
    .trim()
    .split("\n")
    .map((l) => l.trim().split(/\s+/).map(Number) as [number, number]);
  const out: number[] = [];
  const stack = [pid];
  while (stack.length) {
    const p = stack.pop() as number;
    for (const [c, parent] of rows) {
      if (parent === p) {
        out.push(c);
        stack.push(c);
      }
    }
  }
  return out;
}

const definitionProbe = (dir: string) => async (h: Handle) => {
  const defs = await h.request<{ uri: string }[]>("textDocument/definition", {
    textDocument: { uri: runtime.toFileUri(`${dir}/src/index.ts`) },
    position: { line: 2, character: 22 },
  });
  return defs.length === 1 && runtime.fromFileUri(defs[0]?.uri ?? "").endsWith("src/math.ts");
};

type Handle = Awaited<ReturnType<ProviderRegistry["acquire"]>>["handle"];

interface Target {
  name: string;
  provider: LanguageProvider;
  root: string;
  file: string;
  /** A request that must succeed after readiness. */
  probe(handle: Handle): Promise<boolean>;
}

const targets: Target[] = [
  {
    name: "fake",
    provider: createFakeProvider(
      { progress: [{ beginMs: 20, endMs: 150 }] },
      { quietMs: 100, capMs: 5000, serverPath: fakeServer },
    ),
    root: fixture,
    file: `${fixture}/harness.fake`,
    probe: async (h) => {
      const r = await h.request<{ openDocs: string[] }>("fake/state");
      return r.openDocs.length >= 1;
    },
  },
  {
    name: "ts-ls",
    // Pinned: the default on this TS 6 fixture is tsgo, and this target covers ts-ls (tsserver children).
    provider: createTsProvider({ logger, engine: "ts-ls" }),
    root: fixture,
    file: `${fixture}/src/index.ts`,
    probe: definitionProbe(fixture),
  },
  {
    name: "tsgo",
    provider: createTsProvider({ logger }),
    root: fixture7,
    file: `${fixture7}/src/index.ts`,
    probe: async (h) => h.statusInfo().engine === "tsgo" && (await definitionProbe(fixture7)(h)),
  },
];

function report(c: string, ok: boolean, started: number, detail?: string): void {
  process.stdout.write(
    `${JSON.stringify({ runtime: runtime.name, case: c, ok, ms: Math.round(performance.now() - started), ...(detail ? { detail } : {}) })}\n`,
  );
}

async function runCase(name: string, fn: () => Promise<void>): Promise<void> {
  const t = performance.now();
  try {
    await fn();
    report(name, true, t);
  } catch (e) {
    report(name, false, t, e instanceof Error ? e.message : String(e));
  }
}

for (const t of targets) {
  const registry = new ProviderRegistry({ runtime: quietRuntime, logger, providers: [t.provider] });
  let lease: Awaited<ReturnType<ProviderRegistry["acquire"]>> | undefined;
  let pid = 0;
  let kids: number[] = [];

  await runCase(`${t.name}:start`, async () => {
    lease = await registry.acquire(t.root, t.file);
    pid = lease.handle.pid as number;
    if (!alive(pid)) throw new Error("server process not running");
  });

  await runCase(`${t.name}:readiness`, async () => {
    if (!lease) throw new Error("no server");
    await lease.handle.open(t.file);
    const r = await lease.handle.waitReady();
    if (!r.ready) throw new Error(`not ready after ${r.ms} ms`);
    if (!(await t.probe(lease.handle))) throw new Error("probe request gave a wrong answer");
    kids = descendants(pid);
  });

  await runCase(`${t.name}:sync`, async () => {
    if (!lease) throw new Error("no server");
    appendFileSync(t.file, "\n// edited outside groot\n");
    const old = Date.now() / 1000 - 60;
    utimesSync(t.file, old, old);
    const doc = await lease.handle.sync(t.file);
    if (doc.version !== 2 || !doc.text.endsWith("// edited outside groot\n")) {
      throw new Error(`bad sync result: version ${doc.version}`);
    }
    if (!(await t.probe(lease.handle))) throw new Error("probe failed after sync");
  });

  await runCase(`${t.name}:restart`, async () => {
    if (!lease) throw new Error("no server");
    process.kill(pid, "SIGKILL");
    const end = Date.now() + 20_000;
    while (lease.handle.pid === pid || lease.handle.status !== "running") {
      if (Date.now() > end) throw new Error("no restart");
      await sleep(50);
    }
    const r = await lease.handle.waitReady();
    if (!r.ready) throw new Error(`not ready after restart (${r.ms} ms)`);
    if (!(await t.probe(lease.handle))) throw new Error("probe failed after restart");
    kids = descendants(lease.handle.pid as number);
    pid = lease.handle.pid as number;
  });

  await runCase(`${t.name}:exit`, async () => {
    lease?.release();
    await registry.dispose();
    // Poll: the supervisor's fallback (SIGKILL) can take a while under load.
    const end = Date.now() + 5000;
    let left = [pid, ...kids].filter(alive);
    while (left.length && Date.now() < end) {
      await sleep(50);
      left = left.filter(alive);
    }
    if (left.length) {
      const info = left.map((p) => {
        try {
          return `${p}: ${execFileSync("ps", ["-o", "stat=,command=", "-p", String(p)], { encoding: "utf8" }).trim()}`;
        } catch {
          return `${p}: gone`;
        }
      });
      throw new Error(`process still running: ${info.join("; ")}`);
    }
  });
}

// Flush the last JSON line before exit: pipe writes can be async.
process.stdout.write("", () => runtime.exit(0));
