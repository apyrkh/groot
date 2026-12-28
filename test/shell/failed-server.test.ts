// A language server that cannot start, or that crashes twice: every name of one command gets the
// error, nothing is started again, and no text promises a new start.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import { bootCore } from "../../src/boot";
import { createLogger } from "../../src/logger";
import { detectRuntime } from "../../src/runtime";
import { shellDeps } from "../../src/shell/deps";
import { runShell } from "../../src/shell/shell";
import type { Scenario } from "../fake-lsp/server";
import { tempProject } from "../fixture-helpers";
import { recordEngines } from "../started-engines";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

const SOURCE = "export const one = 1;\nexport const two = 2;\nexport const three = 3;\n";
/** The names with their places, so each one goes straight to the server of the file. */
const NAMES = ["one", "a.ts:1", "two", "a.ts:2", "three", "a.ts:3"];
const BROKEN = "#!/bin/sh\necho 'boom line' >&2\nexit 1\n";

/** The shell command on a project whose server is `script`, for one engine setting. */
function shell(engine: string, script: string, files: Record<string, string> = {}) {
  const fx = tempProject({ "a.ts": SOURCE, "server.sh": script, ...files });
  const env: Record<string, string> = {
    GROOT_TS_ENGINE: engine,
    GROOT_TS_SERVER_PATH: join(fx.dir, "server.sh"),
  };
  const { runtime, started } = recordEngines({
    ...detectRuntime(),
    writeStderr: () => {},
    getEnv: (name) => env[name],
    // Scripts of a temp project have no exec bit.
    spawn: (command, args, opts) =>
      command.startsWith(fx.dir)
        ? detectRuntime().spawn("sh", [command, ...args], opts)
        : detectRuntime().spawn(command, args, opts),
  });
  const { core, providers } = bootCore(runtime, createLogger(runtime, "error"));
  cleanups.push(() => fx.cleanup());
  cleanups.push(() => core.dispose());
  const deps = shellDeps(runtime, core, providers, fx.dir);
  return { sh: (...argv: string[]) => runShell(deps, argv), started };
}

const count = (text: string, part: string) => text.split(part).length - 1;

test("no engine can start: the error for each name, each engine started once, no promise", async () => {
  const { sh, started } = shell("tsgo", BROKEN, {
    "node_modules/.bin/typescript-language-server": BROKEN,
  });
  const out = await sh("def", ...NAMES);
  expect(out).toMatchObject({ code: 1, stdout: "" });
  expect(count(out.stderr, "server exited during start\nboom line")).toBe(3);
  expect(out.stderr).not.toMatch(/tries|again|new start/);
  expect(started).toEqual(["tsgo", "ts-ls"]);
});

test("a server that crashes twice: later names get the same error and start nothing", async () => {
  const scenario: Scenario = {
    diagnosticsMs: 0,
    crashOnRequest: 1,
    stderrLines: ["boom line"],
  };
  const fake = join(import.meta.dir, "../fake-lsp/server.ts");
  const { sh, started } = shell(
    "ts-ls",
    `FAKE_LSP='${JSON.stringify(scenario)}' exec bun '${fake}'\n`,
  );
  const out = await sh("def", ...NAMES);
  expect(out).toMatchObject({ code: 1, stdout: "" });
  expect(count(out.stderr, "crashed and was restarted; run the command again")).toBe(1);
  expect(count(out.stderr, "ts server crashed twice:\nboom line")).toBe(2);
  expect(out.stderr).not.toMatch(/tries|new start/);
  expect(started).toHaveLength(2);
});
