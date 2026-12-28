// The `groot` bin as a process: one write at a time, signals, what a killed run leaves, encodings.
import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { waitFor } from "./fake-lsp/helpers";
import { realProcessTimeoutMs, tempProject } from "./fixture-helpers";
import { buildCli, root, runtimesUnderTest } from "./helpers";

const groot = join(root, "dist/groot.js");
beforeAll(buildCli);

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.splice(0).reverse()) c();
});

function project(files: Record<string, string>) {
  const fx = tempProject(files);
  cleanups.push(fx.cleanup);
  const read = (rel: string) => readFileSync(join(fx.dir, rel), "utf8");
  return { dir: fx.dir, lock: join(fx.dir, ".git/groot.lock"), read };
}

interface Run {
  child: ChildProcess;
  done: Promise<{ out: string; err: string; code: number | null; signal: string | null }>;
}

/** Starts groot; the test may signal it, and awaits `done`. */
function start(cwd: string, args: string[], bin = "node"): Run {
  const env = { ...process.env };
  delete env.GROOT_LOG;
  delete env.GROOT_TS_ENGINE;
  const child = spawn(bin, [groot, ...args], { cwd, env, timeout: realProcessTimeoutMs });
  cleanups.push(() => void child.kill("SIGKILL"));
  let out = "";
  let err = "";
  child.stdout.on("data", (c) => {
    out += c;
  });
  child.stderr.on("data", (c) => {
    err += c;
  });
  const done = new Promise<Awaited<Run["done"]>>((resolve) => {
    child.on("close", (code, signal) => resolve({ out, err, code, signal }));
  });
  return { child, done };
}

/** `widget` in `src/core.ts` and in `count` files that import it. */
function widgets(count: number, more: Record<string, string> = {}): Record<string, string> {
  const files: Record<string, string> = {
    "src/core.ts": "export const widget = 1;\nexport const other = 2;\n",
    ...more,
  };
  for (let i = 0; i < count; i++)
    files[`src/f${i}.ts`] =
      `import { other, widget } from "./core";\nexport const v${i} = widget + other;\n`;
  return files;
}

const sources = (dir: string) => readdirSync(join(dir, "src")).filter((f) => f.endsWith(".ts"));
const temps = (dir: string) => readdirSync(join(dir, "src")).filter((f) => f.endsWith(".tmp"));
/** How many source files hold each of the names. */
const holders = (dir: string, ...names: string[]) =>
  names.map(
    (n) =>
      sources(dir).filter((f) =>
        new RegExp(`\\b${n}\\b`).test(readFileSync(join(dir, "src", f), "utf8")),
      ).length,
  );

describe("one write at a time", () => {
  test("two renames of one symbol: one applies, the other finds no symbol", async () => {
    for (let i = 0; i < 3; i++) {
      const p = project(widgets(6));
      const runs = [
        start(p.dir, ["rename", "widget", "beta"]),
        start(p.dir, ["rename", "widget", "gamma"]),
      ];
      const outs = await Promise.all(runs.map((r) => r.done));
      expect(outs.map((o) => o.code).sort()).toEqual([0, 1]);
      expect(outs.find((o) => o.code === 0)?.out).toContain("(applied)");
      expect(outs.find((o) => o.code === 1)?.err).toStartWith(
        'groot: no symbol named "widget"; try:',
      );
      const [old, beta, gamma] = holders(p.dir, "widget", "beta", "gamma") as [
        number,
        number,
        number,
      ];
      expect(old).toBe(0);
      expect([beta, gamma].sort()).toEqual([0, 7]);
      expect(existsSync(p.lock)).toBe(false);
    }
  });

  test("two renames of two symbols in the same files: both apply", async () => {
    const p = project(widgets(6));
    const outs = await Promise.all(
      [
        start(p.dir, ["rename", "widget", "gadget"]),
        start(p.dir, ["rename", "other", "another"]),
      ].map((r) => r.done),
    );
    expect(outs.map((o) => o.code)).toEqual([0, 0]);
    expect(holders(p.dir, "widget", "other", "gadget", "another")).toEqual([0, 0, 7, 7]);
  });

  test("the lock never shows in git status, also in a linked worktree", async () => {
    const p = project(widgets(60));
    const git = (cwd: string, ...args: string[]) => {
      const res = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
        cwd,
        encoding: "utf8",
      });
      expect(res.status).toBe(0);
      return res.stdout;
    };
    git(p.dir, "init", "-q");
    git(p.dir, "add", ".");
    git(p.dir, "commit", "-qm", "x");
    git(p.dir, "worktree", "add", "-q", join(p.dir, ".git/wt"));
    for (const [dir, lock] of [
      [p.dir, p.lock],
      [join(p.dir, ".git/wt"), join(p.dir, ".git/worktrees/wt/groot.lock")],
    ] as const) {
      const run = start(dir, ["rename", "widget", "gadget"]);
      await waitFor(() => existsSync(lock), realProcessTimeoutMs, "the lock");
      const during = git(dir, "status", "--porcelain");
      expect(during).not.toContain("lock");
      expect((await run.done).code).toBe(0);
      const after = git(dir, "status", "--porcelain").trimEnd().split("\n");
      expect(after).toHaveLength(61);
      expect(after.every((l) => l.startsWith(" M src/"))).toBe(true);
      expect(existsSync(lock)).toBe(false);
    }
  });
});

const SIGNALS = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 } as const;

for (const bin of runtimesUnderTest())
  describe(`signals on ${bin}`, () => {
    for (const [signal, code] of Object.entries(SIGNALS) as [keyof typeof SIGNALS, number][]) {
      test(`${signal} before the write: nothing written`, async () => {
        const p = project(widgets(3));
        const run = start(p.dir, ["rename", "widget", "gadget"], bin);
        await waitFor(() => existsSync(p.lock), realProcessTimeoutMs, "the lock");
        run.child.kill(signal);
        const out = await run.done;
        expect(out).toMatchObject({
          code,
          out: "",
          err: "groot: rename interrupted, nothing written\n",
        });
        expect(holders(p.dir, "widget", "gadget")).toEqual([4, 0]);
        expect(existsSync(p.lock)).toBe(false);
      });

      test(`${signal} during the write: every file is written`, async () => {
        const p = project(widgets(300));
        const run = start(p.dir, ["rename", "widget", "gadget"], bin);
        await waitFor(() => temps(p.dir).length > 0, realProcessTimeoutMs, "the write");
        run.child.kill(signal);
        const out = await run.done;
        expect(out).toMatchObject({ code, err: "" });
        expect(out.out).toStartWith("Renamed widget → gadget: 601 edits in 301 files (applied)\n");
        expect(out.out).toEndWith("(interrupted during the write; the rename was applied)\n");
        expect(holders(p.dir, "widget", "gadget")).toEqual([0, 301]);
        expect(temps(p.dir)).toEqual([]);
        expect(existsSync(p.lock)).toBe(false);
      });
    }

    test("the terminal closes during the write: every file is written, groot ends", async () => {
      const p = project(widgets(300));
      const proc = Bun.spawn([bin, groot, "rename", "widget", "gadget"], {
        cwd: p.dir,
        terminal: { data() {} },
      });
      cleanups.push(() => proc.kill("SIGKILL"));
      await waitFor(() => temps(p.dir).length > 0, realProcessTimeoutMs, "the write");
      proc.terminal?.close();
      expect(await proc.exited).toBe(129);
      expect(holders(p.dir, "widget", "gadget")).toEqual([0, 301]);
      expect(temps(p.dir)).toEqual([]);
      expect(existsSync(p.lock)).toBe(false);
    });

    test("SIGINT while mv works: its new folder is gone", async () => {
      const p = project(widgets(3));
      const run = start(p.dir, ["mv", "src/core.ts", "src/new/deep/core.ts"], bin);
      await waitFor(() => existsSync(p.lock), realProcessTimeoutMs, "the lock");
      run.child.kill("SIGINT");
      expect(await run.done).toMatchObject({
        code: 130,
        err: "groot: move interrupted, nothing written\n",
      });
      expect(existsSync(join(p.dir, "src/new"))).toBe(false);
      expect(existsSync(p.lock)).toBe(false);
    });

    test("SIGINT while it waits for another write", async () => {
      const p = project(widgets(1));
      writeFileSync(p.lock, JSON.stringify({ pid: process.pid, id: "x" }));
      const run = start(p.dir, ["rename", "widget", "gadget"], bin);
      // Nothing to see from outside while it waits: signal until it ends.
      const timer = setInterval(() => run.child.kill("SIGINT"), 700);
      const out = await run.done;
      clearInterval(timer);
      expect(holders(p.dir, "widget", "gadget")).toEqual([2, 0]);
      expect(out.code ?? 130).toBe(130);
      expect(existsSync(p.lock)).toBe(true);
    });
  });

describe("after SIGKILL", () => {
  test("during the write: the next run removes the temp files and says so", async () => {
    const p = project(widgets(300));
    const run = start(p.dir, ["rename", "widget", "gadget"]);
    await waitFor(() => temps(p.dir).length > 20, realProcessTimeoutMs, "the write");
    run.child.kill("SIGKILL");
    await run.done;
    expect(existsSync(p.lock)).toBe(true);
    const left = temps(p.dir).length;
    expect(left).toBeGreaterThan(0);
    const next = await start(p.dir, ["rename", "noSuchName", "gizmo"]).done;
    expect(next.code).toBe(1);
    expect(next.err).toStartWith('groot: no symbol named "noSuchName"');
    expect(next.err).toContain(
      `groot: (an earlier groot rename was killed during its write: ${left} temp files removed; some of its files may be changed and some not, check git diff)\n`,
    );
    expect(temps(p.dir)).toEqual([]);
    expect(existsSync(p.lock)).toBe(false);
  });

  test("before the write: the next run applies with no note", async () => {
    const p = project(widgets(3));
    const run = start(p.dir, ["rename", "widget", "gadget"]);
    await waitFor(() => existsSync(p.lock), realProcessTimeoutMs, "the lock");
    run.child.kill("SIGKILL");
    await run.done;
    const next = await start(p.dir, ["rename", "widget", "gizmo"]).done;
    expect(next).toMatchObject({ code: 0, err: "" });
    expect(next.out).toStartWith("Renamed widget → gizmo: 7 edits in 4 files (applied)\n");
    expect(next.out).not.toContain("killed");
  });
});

for (const bin of runtimesUnderTest())
  test(`UTF-16 files are read, and never written (${bin})`, async () => {
    const { dir, read } = project(widgets(1));
    const text = '\uFEFFimport { widget } from "./core";\nexport const wide = widget;\n';
    writeFileSync(join(dir, "src/le.ts"), Buffer.from(text, "utf16le"));
    writeFileSync(join(dir, "src/be.ts"), Buffer.from(text, "utf16le").swap16());
    const refs = await start(dir, ["refs", "widget"], bin).done;
    expect(refs.out).toStartWith("widget: 6 refs in 3 files\n");
    const rename = await start(dir, ["rename", "widget", "w"], bin).done;
    expect(rename).toMatchObject({ code: 1, out: "" });
    expect(rename.err).toContain("src/be.ts is not valid UTF-8 text");
    expect(read("src/core.ts")).toContain("widget");
  });
