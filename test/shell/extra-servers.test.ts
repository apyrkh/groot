// The CSS Modules extra server for real (`cssmodules-language-server`, a dev dependency) next to
// tsgo, through the shell command, in process.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { createToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { extraServers, webStructures } from "../../src/providers/web";
import { detectRuntime } from "../../src/runtime";
import { runShell } from "../../src/shell/shell";
import { allTools } from "../../src/tools";
import { pidAlive, waitFor } from "../fake-lsp/helpers";
import { copyFixture, realProcessTimeoutMs } from "../fixture-helpers";
import { expectGoldenIn } from "../tools/golden";

setDefaultTimeout(realProcessTimeoutMs);

const goldenDir = join(import.meta.dir, "golden");
const golden = (name: string, text: string) => expectGoldenIn(goldenDir, name, text);
const repoBin = join(import.meta.dir, "..", "..", "node_modules", ".bin");

const runtime = { ...detectRuntime(), writeStderr: () => {} };
const logger = createLogger(runtime, "error");

const cleanups: (() => void | Promise<void>)[] = [];
afterAll(async () => {
  for (const c of cleanups.reverse()) await c();
});

/** The fixture with tsgo; with the server installed in its `node_modules/.bin` when asked. */
function shellOn(installed: boolean) {
  const fx = copyFixture("css-modules", { git: true, ts7: true });
  if (installed) {
    mkdirSync(join(fx.dir, "node_modules", ".bin"), { recursive: true });
    symlinkSync(
      join(repoBin, "cssmodules-language-server"),
      join(fx.dir, "node_modules", ".bin", "cssmodules-language-server"),
    );
  }
  const core = createToolCore({
    // `bun run` puts the repo's `node_modules/.bin` (which has the server) on PATH.
    runtime: installed ? runtime : { ...runtime, which: async () => undefined },
    logger,
    providers: [createTsProvider({ logger })],
    structures: webStructures,
    extraServers,
    tools: allTools,
    oneShot: true,
  });
  cleanups.push(() => fx.cleanup());
  cleanups.push(() => core.dispose());
  const sh = (...argv: string[]) =>
    runShell(
      {
        core,
        cwd: fx.dir,
        version: "0.0.0",
        exists: (p) => runtime.exists(p),
        readText: (p) => runtime.readFile(p).catch(() => undefined),
        realpath: (p) => runtime.realpath(p).catch(() => p),
      },
      argv,
    );
  return { fx, core, sh };
}

/** Pids of CSS Modules servers started from this fixture. */
function serverPids(dir: string): number[] {
  let out: string;
  try {
    out = execFileSync("pgrep", ["-f", "cssmodules-language-server"], { encoding: "utf8" });
  } catch {
    return []; // none running
  }
  const pids = out.split("\n").flatMap((l) => (l.trim() ? [Number(l)] : []));
  // Only this fixture's: its cwd is the fixture root.
  return pids.filter((pid) => {
    try {
      return execFileSync("lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"], {
        encoding: "utf8",
      }).includes(dir);
    } catch {
      return false;
    }
  });
}

describe("CSS Modules next to tsgo", () => {
  const on = shellOn(true);

  test("def at styles.card: both places, the rule as body", async () => {
    const out = await on.sh("def", "card", "src/Card.tsx:9");
    expect(out.code).toBe(0);
    golden("extra-def-card", out.stdout);
  });

  test("hover at styles.card: both texts", async () => {
    const out = await on.sh("hover", "card", "src/Card.tsx:9");
    expect(out.code).toBe(0);
    golden("extra-hover-card", out.stdout);
  });

  test("a name with no CSS rule: TypeScript alone, no label", async () => {
    const out = await on.sh("def", "missing", "src/Card.tsx:13", "--no-body");
    expect(out.stdout).not.toContain("[typescript]");
  });

  test("def into a .module.scss: the place and its source line, never a wrong rule", async () => {
    const out = await on.sh("def", "inner", "src/Box.tsx:4");
    expect(out.code).toBe(0);
    golden("extra-def-scss", out.stdout);
  });

  test("def by name only does not ask it", async () => {
    const out = await on.sh("def", "Card", "--no-body");
    expect(out.stdout).not.toContain("[typescript]");
  });

  test("status lists it as found", async () => {
    const out = await on.sh("status");
    expect(out.stdout).toContain("CSS Modules (extra server: def and hover at a place)");
    expect(out.stdout).toContain(
      "  cssmodules-language-server  found · project · node_modules/.bin/cssmodules-language-server",
    );
  });
});

describe("without the server", () => {
  const off = shellOn(false);

  test("def at styles.card is TypeScript's answer alone", async () => {
    const out = await off.sh("def", "card", "src/Card.tsx:9");
    golden("extra-def-card-not-installed", out.stdout);
  });

  test("status says how to get it", async () => {
    const out = await off.sh("status");
    expect(out.stdout).toContain(
      "  cssmodules-language-server  not found · checked node_modules/.bin, PATH · get it: npm i -D cssmodules-language-server",
    );
  });
});

describe("no leftovers", () => {
  test("dispose stops the server", async () => {
    const s = shellOn(true);
    await s.sh("hover", "card", "src/Card.tsx:9");
    const pids = serverPids(s.fx.dir);
    expect(pids.length).toBe(1);
    await s.core.dispose();
    for (const pid of pids) await waitFor(() => !pidAlive(pid), 3000, "the server to exit");
  });
});
