// The `groot` bin as a process: exit codes, stdout and stderr, writes.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pkg from "../package.json" with { type: "json" };
import { copyFixture, realProcessTimeoutMs } from "./fixture-helpers";
import { buildCli, root } from "./helpers";

setDefaultTimeout(realProcessTimeoutMs);

const groot = join(root, "dist/groot.js");
const fx = copyFixture("shell", { git: true });

beforeAll(buildCli);
afterAll(() => fx.cleanup());

function run(...args: string[]) {
  const env = { ...process.env };
  delete env.GROOT_LOG;
  const res = spawnSync("node", [groot, ...args], {
    cwd: fx.dir,
    encoding: "utf8",
    timeout: realProcessTimeoutMs,
    env,
  });
  return { out: res.stdout, err: res.stderr, code: res.status };
}

const read = (rel: string) => readFileSync(join(fx.dir, rel), "utf8");

describe("groot bin", () => {
  test("--help and --version exit 0", () => {
    const help = run("--help");
    expect(help.code).toBe(0);
    expect(help.out).toStartWith("groot: TypeScript and JavaScript code navigation");
    expect(run("--version")).toEqual({ out: `groot ${pkg.version}\n`, err: "", code: 0 });
  });

  test("a reader that stops early is not a crash", () => {
    // `true` exits before groot writes, so the write hits a closed pipe.
    const res = spawnSync("sh", ["-c", `node "${groot}" --help | true`], {
      cwd: fx.dir,
      encoding: "utf8",
    });
    expect(res.stderr).toBe("");
  });

  test("instructions prints the shipped file", () => {
    const out = run("instructions");
    expect(out.code).toBe(0);
    expect(out.out).toBe(readFileSync(join(root, "skills/groot/shell-instructions.md"), "utf8"));
  });

  test("a missing file is exactly one line on stderr, exit 1", () => {
    expect(run("outline", "nope.ts")).toEqual({
      out: "",
      err: "groot: file not found: nope.ts\n",
      code: 1,
    });
  });

  test("an unknown name is one line on stderr, exit 1; no log lines", () => {
    const out = run("refs", "noSuchName");
    expect(out.code).toBe(1);
    expect(out.out).toBe("");
    expect(out.err).toBe('groot: no symbol named "noSuchName"; try: groot symbols noSuchName\n');
  });

  test("several matches: the list on stdout, exit 2", () => {
    const out = run("refs", "HonoRequest");
    expect(out.code).toBe(2);
    expect(out.err).toBe("");
    expect(out.out).toStartWith('2 matches for "HonoRequest"; run one:\n');
  });

  test("a typo in --dry-run writes nothing, exit 1", () => {
    const before = read("src/lib/greet.ts");
    const out = run("rename", "greet", "salute", "--dryrun");
    expect(out.code).toBe(1);
    expect(read("src/lib/greet.ts")).toBe(before);
  });

  test("mv: dry run, a refusal, then a move with two importers", () => {
    const dry = run("mv", "src/lib/greet.ts", "src/lib/hello.ts", "--dry-run");
    expect(dry.code).toBe(0);
    expect(existsSync(join(fx.dir, "src/lib/greet.ts"))).toBe(true);

    const refused = run("mv", "src/lib/greet.ts", "src/body.ts");
    expect(refused.code).toBe(1);
    expect(refused.out).toBe("");
    expect(refused.err.trim().split("\n")).toHaveLength(1);
    expect(existsSync(join(fx.dir, "src/lib/greet.ts"))).toBe(true);

    const moved = run("mv", "src/lib/greet.ts", "src/lib/hello.ts");
    expect(moved.code).toBe(0);
    expect(existsSync(join(fx.dir, "src/lib/greet.ts"))).toBe(false);
    expect(existsSync(join(fx.dir, "src/lib/hello.ts"))).toBe(true);
    expect(read("src/app.ts")).toContain('from "./lib/hello"');
    expect(read("src/job.ts")).toContain('from "./lib/hello"');
  });

  test("rename writes", () => {
    const out = run("rename", "urlOf", "urlFor");
    expect(out.code).toBe(0);
    expect(read("src/client/types.ts")).toContain("function urlFor");
  });
});
