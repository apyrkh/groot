// The `groot` bin as a process: exit codes, stdout and stderr, writes.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import pkg from "../package.json" with { type: "json" };
import { LOAD } from "../src/core/budget";
import { copyFixture, realProcessTimeoutMs } from "./fixture-helpers";
import { buildCli, root } from "./helpers";

const groot = join(root, "dist/groot.js");
const fx = copyFixture("shell", { git: true });

beforeAll(buildCli);
afterAll(() => fx.cleanup());

function run(...args: string[]) {
  return runIn(fx.dir, ...args);
}

function runIn(cwd: string, ...args: string[]) {
  const env = { ...process.env };
  delete env.GROOT_LOG;
  delete env.GROOT_TS_ENGINE;
  const res = spawnSync("node", [groot, ...args], {
    cwd,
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

  test("status resolves the engines and starts no server", () => {
    const res = run("status");
    expect(res.code).toBe(0);
    expect(res.err).toBe("");
    const lines = res.out.split("\n");
    // No pid, and no running servers.
    expect(lines[0]).toMatch(/^groot \d+\.\d+\.\d+ · (node|bun) \S+$/);
    expect(lines[1]).toMatch(/^language servers for .* \(found, not started\):$/);
    expect(lines[2]).toBe("TypeScript");
    expect(lines[3]).toMatch(/^ {2}tsgo {2}first · TS 7\.\d+\.\d+ · (project|PATH|bundled) · \S+$/);
    expect(lines[4]).toMatch(/^ {2}typescript-language-server {2}fallback · TS \d/);
    expect(res.out).not.toContain("pid");
    expect(res.out).not.toContain("running");
  });

  test("status names a wrong override and does not suggest an install", () => {
    const res = spawnSync("node", [groot, "status"], {
      cwd: fx.dir,
      encoding: "utf8",
      env: { ...process.env, GROOT_TS_SERVER_PATH: "/no/such/server" },
    });
    expect(res.stdout).toContain("TypeScript (set: GROOT_TS_SERVER_PATH=/no/such/server)");
    expect(res.stdout).toContain(
      "not found · checked GROOT_TS_SERVER_PATH=/no/such/server (does not exist)\n",
    );
  });

  test("a reader that stops early is not a crash", () => {
    // `true` exits before groot writes, so the write hits a closed pipe.
    const res = spawnSync("sh", ["-c", `node "${groot}" --help | true`], {
      cwd: fx.dir,
      encoding: "utf8",
    });
    expect(res.stderr).toBe("");
  });

  for (const bin of ["node", "bun"]) {
    test(`GROOT_LOG=debug on ${bin}: logs go to stderr, stdout is the same answer`, () => {
      const plain = run("outline", "src/app.ts");
      expect(plain.code).toBe(0);
      const env: NodeJS.ProcessEnv = { ...process.env, GROOT_LOG: "debug" };
      delete env.GROOT_TS_ENGINE;
      const res = spawnSync(bin, [groot, "outline", "src/app.ts"], {
        cwd: fx.dir,
        encoding: "utf8",
        timeout: realProcessTimeoutMs,
        env,
      });
      expect(res.status).toBe(0);
      expect(res.stdout).toBe(plain.out);
      expect(res.stderr).toMatch(/^\[groot\] (info|debug): /m);
      expect(res.stdout).not.toContain("[groot]");
    });
  }

  test("exit after the answer: a server that ignores shutdown is killed, groot exits within about 3 s", () => {
    const dir = mkdtempSync(join(tmpdir(), "groot-fake-lsp-"));
    try {
      const pidFile = join(dir, "pid");
      const server = join(dir, "fake-lsp.mjs");
      // Answers `initialize`, then null to every request; never answers `shutdown`, ignores `exit`.
      writeFileSync(
        server,
        [
          "#!/usr/bin/env node",
          'import { writeFileSync } from "node:fs";',
          "writeFileSync(process.env.FAKE_PID_FILE, String(process.pid));",
          "let buf = Buffer.alloc(0);",
          "const send = (m) => {",
          '  const b = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...m }));',
          '  process.stdout.write("Content-Length: " + b.length + "\\r\\n\\r\\n");',
          "  process.stdout.write(b);",
          "};",
          'process.stdin.on("data", (c) => {',
          "  buf = Buffer.concat([buf, c]);",
          "  for (;;) {",
          '    const i = buf.indexOf("\\r\\n\\r\\n");',
          "    if (i < 0) return;",
          "    const n = Number(/Content-Length: (\\d+)/i.exec(buf.subarray(0, i).toString())[1]);",
          "    if (buf.length < i + 4 + n) return;",
          "    const msg = JSON.parse(buf.subarray(i + 4, i + 4 + n).toString());",
          "    buf = buf.subarray(i + 4 + n);",
          '    if (msg.id === undefined || msg.method === "shutdown") continue;',
          '    send({ id: msg.id, result: msg.method === "initialize" ? { capabilities: { documentSymbolProvider: true } } : null });',
          "  }",
          "});",
          "setInterval(() => {}, 1000);",
          "",
        ].join("\n"),
        { mode: 0o755 },
      );
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        GROOT_TS_SERVER_PATH: server,
        FAKE_PID_FILE: pidFile,
      };
      delete env.GROOT_LOG;
      delete env.GROOT_TS_ENGINE;
      const start = performance.now();
      const res = spawnSync("node", [groot, "outline", "src/app.ts"], {
        cwd: fx.dir,
        encoding: "utf8",
        timeout: realProcessTimeoutMs,
        env,
      });
      const ms = performance.now() - start;
      expect(res.status).toBe(0);
      expect(res.stdout).toContain("src/app.ts");
      expect(ms).toBeLessThan(5000);
      const pid = Number(readFileSync(pidFile, "utf8"));
      expect(() => process.kill(pid, 0)).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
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

  test("at with several places: answers on stdout, one prefixed line per error, exit 1", () => {
    const out = run("at", "src/store.ts:19", "nope.ts:1", "src/store.ts:1", "--no-body");
    expect(out.code).toBe(1);
    expect(out.out).toStartWith("src/store.ts:19 → function collect (lines 16-22)\n");
    expect(out.out).toContain("\n\nsrc/store.ts:1 → top level, outside every symbol\n  import ");
    expect(out.err).toBe("groot: file not found: nope.ts\n");
  });

  test("def after a name: a missing file with a line is a file, a bare one is a name", () => {
    expect(run("def", "greet", "nope.ts:3")).toEqual({
      out: "",
      err: "groot: file not found: nope.ts\n",
      code: 1,
    });
    const bare = run("def", "greet", "nope.ts", "--no-body");
    expect(bare.out).toStartWith("greet → src/lib/greet.ts:1:17 (lines 1-3)\n");
    expect(bare.err).toBe('groot: no symbol named "nope.ts"; try: groot symbols ts\n');
    expect(bare.code).toBe(1);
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

describe("groot bin in a monorepo with no root tsconfig (default engine)", () => {
  // Three packages, each with its own tsconfig: the server loads only the project of an open file.
  const base = realpathSync(mkdtempSync(join(tmpdir(), "groot-shell-mono-")));
  afterAll(() => rmSync(base, { recursive: true, force: true }));
  const write = (rel: string, text: string) => {
    mkdirSync(dirname(join(base, rel)), { recursive: true });
    writeFileSync(join(base, rel), text);
  };
  mkdirSync(join(base, ".git"));
  write("package.json", '{"name":"mono","private":true}\n');
  for (const p of ["pkg-00", "pkg-01", "pkg-02"]) {
    write(`packages/${p}/package.json`, `{"name":"${p}"}\n`);
    write(
      `packages/${p}/tsconfig.json`,
      '{"compilerOptions":{"strict":true,"module":"esnext","moduleResolution":"bundler"},"include":["src"]}\n',
    );
    write(`packages/${p}/src/index.ts`, `export const name = "${p}";\n`);
  }
  write(
    "packages/pkg-00/src/widget.ts",
    'export function makeWidget(): string {\n  return "a";\n}\n',
  );
  write(
    "packages/pkg-02/src/widget.ts",
    "export function makeWidget(): number {\n  return 1;\n}\n",
  );
  // Before src/ in warm-up order, but outside the package's tsconfig: tsgo opens it in an
  // inferred project and, for a composite config, does not load the package's project.
  write("packages/pkg-02/scripts/note.ts", "// makeWidget lives in src\nexport const x = 1;\n");
  write(
    "packages/pkg-02/tsconfig.json",
    '{"compilerOptions":{"strict":true,"module":"esnext","moduleResolution":"bundler","composite":true},"include":["src"]}\n',
  );
  write(
    "packages/pkg-01/src/use.ts",
    'import { makeWidget } from "../../pkg-00/src/widget";\nexport const w = makeWidget();\n',
  );

  test("two packages declare the name: both are listed, exit 2", () => {
    const out = runIn(base, "rename", "makeWidget", "makeGadget");
    expect(out.code).toBe(2);
    expect(out.out).toBe(
      [
        '2 matches for "makeWidget"; run one:',
        "groot rename makeWidget makeGadget packages/pkg-00/src/widget.ts:1   # makeWidget",
        "groot rename makeWidget makeGadget packages/pkg-02/src/widget.ts:1   # makeWidget",
        "",
      ].join("\n"),
    );
  });

  test("a rename of one declaration edits its importer in another package", () => {
    const out = runIn(
      base,
      "rename",
      "makeWidget",
      "makeGadget",
      "packages/pkg-00/src/widget.ts:1",
      "--dry-run",
    );
    expect(out.code).toBe(0);
    expect(out.out).toContain("packages/pkg-01/src/use.ts: 1:10, 2:18");
  });
});

/** A temp workspace root with a `.git` marker; `write` adds files and remembers them. */
function workspace(prefix: string, opts: { git?: "marker" | "repo" } = {}) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  afterAll(() => rmSync(base, { recursive: true, force: true }));
  const files = new Map<string, string>();
  const write = (rel: string, text: string) => {
    mkdirSync(dirname(join(base, rel)), { recursive: true });
    writeFileSync(join(base, rel), text);
    files.set(rel, text);
  };
  if (opts.git === "repo") spawnSync("git", ["init", "-q"], { cwd: base });
  else mkdirSync(join(base, ".git"));
  const unchanged = () => {
    for (const [rel, text] of files) expect(readFileSync(join(base, rel), "utf8")).toBe(text);
  };
  return { base, write, unchanged };
}

const TSCONFIG =
  '{"compilerOptions":{"strict":true,"module":"esnext","moduleResolution":"bundler"},"include":["src"]}\n';

/** `pkg-00` declares `makeThing`; packages 1..importers import it. */
function importers(prefix: string, count: number) {
  const ws = workspace(prefix);
  ws.write("package.json", '{"name":"mono","private":true}\n');
  for (let i = 0; i <= count; i++) {
    const p = `pkg-${String(i).padStart(3, "0")}`;
    ws.write(`packages/${p}/package.json`, `{"name":"${p}"}\n`);
    ws.write(`packages/${p}/tsconfig.json`, TSCONFIG);
    ws.write(
      `packages/${p}/src/index.ts`,
      i === 0
        ? "export function makeThing(): number {\n  return 1;\n}\n"
        : `import { makeThing } from "../../pkg-000/src/index";\nexport const t${i} = makeThing();\n`,
    );
  }
  return ws;
}

describe("groot bin: a name used in many packages", () => {
  // 30 importing packages: far under the limits of one command.
  const ws = importers("groot-shell-30-", 30);

  test("refs by name answers instead of listing a cut search", () => {
    const out = runIn(ws.base, "refs", "makeThing");
    expect(out.code).toBe(0);
    expect(out.out).toStartWith("makeThing: 60 refs in 30 files");
  });

  test("rename by name renames every importer", () => {
    const out = runIn(ws.base, "rename", "makeThing", "makeStuff");
    expect(out.code).toBe(0);
    const last = readFileSync(join(ws.base, "packages/pkg-030/src/index.ts"), "utf8");
    expect(last).toContain("makeStuff");
    expect(last).not.toContain("makeThing");
  });
});

describe("groot bin: more importing packages than one run may load", () => {
  const over = LOAD.dependentFiles + 6;
  const ws = importers("groot-shell-over-", over);

  test("a rename from a place is refused, nothing written, honest ways on", () => {
    const out = runIn(
      ws.base,
      "rename",
      "makeThing",
      "makeStuff",
      "packages/pkg-000/src/index.ts:1",
    );
    expect(out.code).toBe(1);
    expect(out.out).toBe("");
    expect(out.err).toStartWith(
      `groot: rename not started, nothing written: 6 files use "makeThing" in projects that are not loaded: `,
    );
    expect(out.err).toEndWith(
      ". Use --dry-run for the edits known now and change the rest by hand\n",
    );
    expect(out.err.trimEnd().split("\n")).toHaveLength(1);
    expect(out.err).not.toMatch(/repeat|lsp_|MCP/i);
    ws.unchanged();
  });

  test("a dry run notes the files left out without telling to repeat the call", () => {
    const out = runIn(
      ws.base,
      "rename",
      "makeThing",
      "makeStuff",
      "packages/pkg-000/src/index.ts:1",
      "--dry-run",
    );
    expect(out.code).toBe(0);
    expect(out.out).toContain("not searched: packages/");
    expect(out.out).toContain("(+1 more not searched; search these files as text)");
    expect(out.out).not.toMatch(/repeat/i);
  });

  test("refs from a place says the same", () => {
    const out = runIn(ws.base, "refs", "makeThing", "packages/pkg-000/src/index.ts:1");
    expect(out.code).toBe(0);
    expect(out.out).toContain("not searched; search these files as text)");
    expect(out.out).not.toMatch(/repeat/i);
  });

  test("a name search past the budget is a cut list, and the rename writes nothing", () => {
    const out = runIn(ws.base, "rename", "makeThing", "makeStuff");
    expect(out.code).toBe(2);
    expect(out.out).toStartWith('at least 1 match for "makeThing"; the search was cut');
    ws.unchanged();
  });

  test("symbols says what was searched, not to repeat", () => {
    const out = runIn(ws.base, "symbols", "makeThing");
    expect(out.code).toBe(0);
    expect(out.out).toMatch(
      /\(searched \d+ of \d+ projects; use a longer query, or rg for the rest\)/,
    );
    expect(out.out).not.toMatch(/repeat/i);
  });
});

describe("groot bin: a file that no config owns", () => {
  // The tsconfig includes only index.ts; scripts/ is outside it.
  const setup = (second: boolean) => {
    const ws = workspace("groot-shell-unowned-");
    ws.write(
      "tsconfig.json",
      '{"compilerOptions":{"strict":true,"module":"esnext","moduleResolution":"bundler"},"include":["index.ts"]}\n',
    );
    ws.write(
      "index.ts",
      second ? "export function buildAll(): string {\n  return '';\n}\n" : "export const a = 1;\n",
    );
    ws.write(
      "scripts/tool.ts",
      "export function buildAll(): number {\n  return 1;\n}\nbuildAll();\n",
    );
    return ws;
  };

  test("its declaration is found by name", () => {
    const ws = setup(false);
    const out = runIn(ws.base, "refs", "buildAll");
    expect(out.code).toBe(0);
    expect(out.out).toContain("scripts/tool.ts");
  });

  test("a second declaration in a config project makes a list, and a rename writes nothing", () => {
    const ws = setup(true);
    const out = runIn(ws.base, "rename", "buildAll", "buildEverything");
    expect(out.code).toBe(2);
    expect(out.out).toStartWith('2 matches for "buildAll"; run one:\n');
    expect(out.out).toContain("scripts/tool.ts:1");
    ws.unchanged();
  });
});

describe("groot bin: .gitignore", () => {
  const setup = (git: "marker" | "repo", ignoredText: string) => {
    const ws = workspace("groot-shell-gitignore-", { git });
    ws.write(".gitignore", "generated/\n");
    ws.write("tsconfig.json", TSCONFIG);
    ws.write("src/a.ts", "export function makeWidget(): number {\n  return 1;\n}\nmakeWidget();\n");
    ws.write("scripts/note.ts", "// makeWidget is made in src\nexport const n = 1;\n");
    ws.write("generated/x.ts", ignoredText);
    return ws;
  };

  test("a declaration in an ignored folder is not a second match", () => {
    const ws = setup("repo", "export function makeWidget(): string {\n  return '';\n}\n");
    const out = runIn(ws.base, "rename", "makeWidget", "makeGadget");
    expect(out.code).toBe(0);
    expect(readFileSync(join(ws.base, "src/a.ts"), "utf8")).toContain("makeGadget");
    expect(readFileSync(join(ws.base, "generated/x.ts"), "utf8")).toContain("makeWidget");
  });

  test("text mentions after a rename skip ignored files and list the others", () => {
    const ws = setup("repo", "// makeWidget, generated\nexport const g = 1;\n");
    const out = runIn(ws.base, "rename", "makeWidget", "makeGadget");
    expect(out.code).toBe(0);
    expect(out.out).toContain("scripts/note.ts:1");
    expect(out.out).not.toContain("generated/");
  });

  test("without a git work tree nothing is skipped", () => {
    const ws = setup("marker", "export function makeWidget(): string {\n  return '';\n}\n");
    const out = runIn(ws.base, "rename", "makeWidget", "makeGadget");
    expect(out.code).toBe(2);
    expect(out.out).toContain("generated/x.ts:1");
    ws.unchanged();
  });
});

describe("groot check right after an edit of a dependency", () => {
  for (const engine of ["tsgo", "ts-ls"]) {
    test(`${engine}: the new error is listed, and gone when the edit is undone`, () => {
      const project = copyFixture("single", { git: true, ts7: engine === "tsgo" });
      try {
        const check = () =>
          spawnSync("node", [groot, "check", "src/index.ts"], {
            cwd: project.dir,
            encoding: "utf8",
            timeout: realProcessTimeoutMs,
            env: { ...process.env, GROOT_LOG: "", GROOT_TS_ENGINE: engine },
          });
        const dependency = join(project.dir, "src/math.ts");
        const original = readFileSync(dependency, "utf8");
        writeFileSync(dependency, original.replace("a: number, b", "a: string, b"));
        const broken = check();
        expect(broken.stdout).toContain("src/index.ts — 1 error");
        expect(broken.stdout).toContain("TS2345");
        expect(broken.status).toBe(3);
        writeFileSync(dependency, original);
        const fixed = check();
        expect(fixed.stdout).toStartWith("clean: src/index.ts\n");
        expect(fixed.status).toBe(0);
      } finally {
        project.cleanup();
      }
    });
  }
});

describe("the command after a write", () => {
  for (const engine of ["tsgo", "ts-ls"]) {
    test(`${engine}: refs and check see a rename, then a move`, () => {
      const project = copyFixture("single", { git: true, ts7: engine === "tsgo" });
      try {
        const command = (...args: string[]) =>
          spawnSync("node", [groot, ...args], {
            cwd: project.dir,
            encoding: "utf8",
            timeout: realProcessTimeoutMs,
            env: { ...process.env, GROOT_LOG: "", GROOT_TS_ENGINE: engine },
          });
        expect(command("rename", "add", "plus").status).toBe(0);
        expect(command("refs", "plus").stdout).toStartWith("plus: 4 refs in 2 files\n");
        expect(command("refs", "add").status).toBe(1);
        const files = ["src/index.ts", "src/other.ts"];
        expect(command("check", ...files).stdout).toStartWith(
          "clean: src/index.ts, src/other.ts\n",
        );
        expect(command("mv", "src/math.ts", "src/lib/math.ts").status).toBe(0);
        expect(command("def", "plus").stdout).toStartWith("plus → src/lib/math.ts:1:17");
        expect(command("check", ...files).stdout).toStartWith(
          "clean: src/index.ts, src/other.ts\n",
        );
      } finally {
        project.cleanup();
      }
    });
  }
});
