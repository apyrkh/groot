import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bootCore } from "../../src/boot";
import { createToolCore, type ToolCoreDeps } from "../../src/core/tool-core";
import type { ExtraServer } from "../../src/providers/types";
import { webStructures } from "../../src/providers/web";
import { allTools } from "../../src/tools";
import { makeEnv, pidAlive, type TestEnv, waitFor } from "../fake-lsp/helpers";
import { expectGolden } from "./golden";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

const SERVER = join(import.meta.dir, "..", "fake-lsp", "extra-server.ts");
/** Generous, so a loaded machine (parallel tests, CI) never misses it by accident. */
const DEADLINE_MS = 3000;
/** For the tests of a missed deadline. */
const SHORT_MS = 400;

/** The fake extra server, asked for `.fake` files that hold `STYLE`. */
const decl = (mode: string): ExtraServer => ({
  name: "fake-extra",
  label: "Fake Extra",
  extensions: [".fake"],
  command: "fake-extra",
  args: [mode],
  install: "npm i -D fake-extra",
  requests: ["definition", "hover"],
  wants: (text) => text.includes("STYLE"),
});

interface Setup {
  env: TestEnv;
  log: string;
  run(tool: string, args: Record<string, unknown>): Promise<{ text: string; isError?: boolean }>;
  dispose(): Promise<void>;
  /** Pids the fake extra server wrote at its starts. */
  pids(): number[];
  /**
   * Processes started, written by the wrapper script before the server runs: a server killed at
   * a short deadline on a loaded machine may not have written its pid yet.
   */
  starts(): number;
  /** Request and notification methods the fake extra server got. */
  methods(): string[];
}

function setup(
  mode: string,
  opts: {
    install?: boolean;
    core?: Partial<ToolCoreDeps>;
    extra?: boolean;
    deadlineMs?: number;
  } = {},
): Setup {
  const env = makeEnv({ hoverText: "fake hover", diagnosticsMs: 0 }, { quietMs: 20 });
  cleanups.push(() => env.cleanup());
  env.file("a.fake", "card STYLE\nsecond line\n");
  env.file("b.fake", "card plain\n");
  env.file("styles.css", "/* card */\n.card {\n  color: red;\n}\n.x {}\n");
  const log = join(env.root, "extra.log");
  if (opts.install !== false) {
    const bin = join(env.root, "node_modules", ".bin");
    mkdirSync(bin, { recursive: true });
    const script = join(bin, "fake-extra");
    writeFileSync(
      script,
      `#!/bin/sh\necho spawn >> '${log}'\nFAKE_EXTRA_LOG='${log}' exec bun '${SERVER}' "$@"\n`,
    );
    chmodSync(script, 0o755);
  }
  const core = createToolCore({
    runtime: env.runtime,
    logger: env.logger,
    providers: [env.provider],
    structures: webStructures,
    extraServers: opts.extra === false ? [] : [decl(mode)],
    extraDeadlineMs: opts.deadlineMs ?? DEADLINE_MS,
    tools: allTools,
    oneShot: true,
    ...opts.core,
  });
  cleanups.push(() => core.dispose());
  const lines = () => (existsSync(log) ? readFileSync(log, "utf8").split("\n") : []);
  return {
    env,
    log,
    run: (tool, args) => core.run(tool, args, { root: env.root }),
    dispose: () => core.dispose(),
    pids: () => lines().flatMap((l) => (l.startsWith("pid ") ? [Number(l.slice(4))] : [])),
    starts: () => lines().filter((l) => l === "spawn").length,
    methods: () => lines().filter((l) => l !== "" && l !== "spawn" && !l.startsWith("pid ")),
  };
}

const at = (file = "a.fake", more: Record<string, unknown> = {}) => ({
  file,
  line: 1,
  column: 1,
  extra: true,
  ...more,
});

/** The same call with no extra server at all: what the answer must equal when it adds nothing. */
async function plain(tool: string, args: Record<string, unknown>): Promise<string> {
  const s = setup("ok", { extra: false });
  return (await s.run(tool, args)).text;
}

describe("extra servers: merged answers", () => {
  test("def lists the places of both servers, labelled, with the CSS rule as body", async () => {
    const s = setup("ok");
    const r = await s.run("lsp_definition", at("a.fake", { body: true }));
    expect(r.isError).toBeUndefined();
    expectGolden("extra-def-merged", r.text);
  });

  test("def without body prints the source line of the CSS place", async () => {
    const s = setup("ok");
    expectGolden("extra-def-merged-no-body", (await s.run("lsp_definition", at())).text);
  });

  test("hover prints each text under its server", async () => {
    const s = setup("ok");
    expectGolden("extra-hover-merged", (await s.run("lsp_hover", at())).text);
  });

  test("an empty answer of the extra server leaves the output as it is", async () => {
    const s = setup("empty");
    const def = (await s.run("lsp_definition", at())).text;
    const hover = (await s.run("lsp_hover", at())).text;
    expect(def).toBe(await plain("lsp_definition", at()));
    expect(hover).toBe(await plain("lsp_hover", at()));
    expect(def).not.toContain("[");
  });
});

describe("extra servers: when they are asked", () => {
  test("not installed: same answer, no note, nothing started", async () => {
    const s = setup("ok", { install: false });
    expect((await s.run("lsp_definition", at())).text).toBe(await plain("lsp_definition", at()));
  });

  test("a file without the signal starts nothing", async () => {
    const s = setup("ok");
    await s.run("lsp_definition", at("b.fake"));
    expect(s.pids()).toEqual([]);
  });

  test("a call without a place given starts nothing", async () => {
    const s = setup("ok");
    await s.run("lsp_definition", at("a.fake", { extra: false }));
    await s.run("lsp_hover", at("a.fake", { extra: false }));
    expect(s.pids()).toEqual([]);
  });

  test("def --type and impl do not ask it", async () => {
    const s = setup("ok");
    await s.run("lsp_definition", at("a.fake", { kind: "type" }));
    expect(s.pids()).toEqual([]);
  });

  test("a request the server does not declare is not sent", async () => {
    const s = setup("no-hover");
    const r = await s.run("lsp_hover", at());
    expect(r.text).toBe(await plain("lsp_hover", at()));
    expect(s.pids().length).toBe(1);
    expect(s.methods()).not.toContain("textDocument/hover");
  });

  test("off: nothing is started, status says off", async () => {
    const s = setup("ok", { core: { extraServersOff: true } });
    expect((await s.run("lsp_definition", at())).text).toBe(await plain("lsp_definition", at()));
    expect(s.pids()).toEqual([]);
    const status = (await s.run("groot_status", {})).text;
    expect(status).toContain("Fake Extra (extra server, off: GROOT_EXTRA_SERVERS=off)");
  });
});

describe("extra servers: deadline, kill, failure", () => {
  test("a server that never answers is killed at the deadline, the answer comes with a note", async () => {
    const s = setup("no-answer", { deadlineMs: SHORT_MS });
    const t0 = performance.now();
    const r = await s.run("lsp_definition", at());
    const ms = performance.now() - t0;
    expect(r.text).toContain("→ a.fake:1:1");
    expect(r.text).not.toContain("[fake");
    expect(r.text).toContain("(fake-extra did not answer in 0.4 s: its answer is not included)");
    expect(ms).toBeLessThan(SHORT_MS + 1500);
    const [pid] = s.pids();
    await waitFor(() => !pidAlive(pid), 2000, "the killed server to exit");
    // The next call starts a new process.
    await s.run("lsp_definition", at());
    expect(s.starts()).toBe(2);
  });

  test("long-lived: two misses in a row stop it for the session, with one note", async () => {
    const s = setup("no-answer", { core: { oneShot: false }, deadlineMs: SHORT_MS });
    const first = (await s.run("lsp_definition", at())).text;
    expect(first).toContain("(fake-extra did not answer in 0.4 s: its answer is not included)");
    const second = (await s.run("lsp_hover", at())).text;
    expect(second).toContain(
      "(fake-extra did not answer in 0.4 s, 2 times in a row: its answer is not included, and groot does not ask it again until it restarts)",
    );
    expect(s.starts()).toBe(2);
    for (const pid of s.pids())
      await waitFor(() => !pidAlive(pid), 2000, "the killed server to exit");
    // Calls 3 to 10: no new process, no note, the plain answer.
    const want = await plain("lsp_definition", at());
    for (let i = 3; i <= 10; i++) expect((await s.run("lsp_definition", at())).text).toBe(want);
    expect(s.starts()).toBe(2);
  });

  test("an extra server never counts for the server budget", async () => {
    const s = setup("ok", { core: { oneShot: false, maxServers: 1, minEvictIdleMs: 0 } });
    await s.run("lsp_definition", at());
    await new Promise((r) => setTimeout(r, 100));
    expect(s.env.logs.join("")).not.toContain("server cap");
    const status = (await s.run("groot_status", {})).text;
    expect(status.split("\n").some((l) => l.startsWith("fake-extra "))).toBe(true);
  });

  test("a server that never answers initialize is killed at the deadline", async () => {
    const s = setup("no-init", { deadlineMs: SHORT_MS });
    const r = await s.run("lsp_hover", at());
    expect(r.text).toContain("fake hover");
    expect(r.text).toContain("(fake-extra did not answer in 0.4 s: its answer is not included)");
    const [pid] = s.pids();
    await waitFor(() => !pidAlive(pid), 2000, "the killed server to exit");
  });

  test("a slow answer within the deadline is merged", async () => {
    const s = setup("delay:100");
    expect((await s.run("lsp_definition", at())).text).toContain("[fake-extra]");
  });

  test("a server that exits at start gives a failed note at once", async () => {
    const s = setup("exit");
    const t0 = performance.now();
    const r = await s.run("lsp_definition", at());
    expect(performance.now() - t0).toBeLessThan(DEADLINE_MS);
    expect(r.text).toContain("→ a.fake:1:1");
    expect(r.text).toMatch(/\(fake-extra failed: .+; its answer is not included\)/);
  });

  test("dispose leaves no process of the extra server", async () => {
    const s = setup("ok");
    await s.run("lsp_definition", at());
    const [pid] = s.pids();
    expect(pidAlive(pid)).toBe(true);
    await s.dispose();
    await waitFor(() => !pidAlive(pid), 2000, "the extra server to exit");
  });
});

describe("extra servers: status", () => {
  test("found and not found", async () => {
    const found = setup("ok");
    const a = (await found.run("groot_status", {})).text;
    expect(a).toContain("Fake Extra (extra server: def and hover at a place)");
    expect(a).toContain("  fake-extra  found · project · node_modules/.bin/fake-extra");
    const missing = setup("ok", { install: false });
    const b = (await missing.run("groot_status", {})).text;
    expect(b).toContain(
      "  fake-extra  not found · checked node_modules/.bin, PATH · get it: npm i -D fake-extra",
    );
  });

  test("a running extra server is ready at once in a long-lived process", async () => {
    const s = setup("ok", { core: { oneShot: false } });
    await s.run("lsp_hover", at());
    const status = (await s.run("groot_status", {})).text;
    const line = status.split("\n").find((l) => l.startsWith("fake-extra "));
    expect(line).toContain("· ready ·");
  });
});

describe("extra servers: boot", () => {
  test("GROOT_EXTRA_SERVERS=off reaches the core", async () => {
    const env = makeEnv();
    cleanups.push(() => env.cleanup());
    const runtime = {
      ...env.runtime,
      getEnv: (k: string) => (k === "GROOT_EXTRA_SERVERS" ? "off" : env.runtime.getEnv(k)),
    };
    const { core } = bootCore(runtime, env.logger, true);
    cleanups.push(() => core.dispose());
    const status = (await core.run("groot_status", {}, { root: env.root })).text;
    expect(status).toContain("CSS Modules (extra server, off: GROOT_EXTRA_SERVERS=off)");
  });
});
