// CSS, HTML and JSON files: structure from groot's own parse, no language server for them. In
// process, on a temp copy of the `web` fixture (TS files use the real TypeScript server).
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { webStructures } from "../../src/providers/web";
import { detectRuntime } from "../../src/runtime";
import { grepFiles } from "../../src/shell/grep";
import { runShell } from "../../src/shell/shell";
import { allTools } from "../../src/tools";
import { copyFixture, realProcessTimeoutMs } from "../fixture-helpers";
import { root } from "../helpers";
import { expectGoldenIn } from "../tools/golden";

setDefaultTimeout(realProcessTimeoutMs);

const golden = (name: string, text: string) =>
  expectGoldenIn(join(import.meta.dir, "golden"), name, text);

const runtime = { ...detectRuntime(), writeStderr: () => {} };
const logger = createLogger(runtime, "error");
const provider = createTsProvider({ logger });
const fx = copyFixture("web", { git: true });
const core = createToolCore({
  runtime,
  logger,
  providers: [provider],
  structures: webStructures,
  tools: allTools,
  oneShot: true,
});
afterAll(async () => {
  await core.dispose();
  fx.cleanup();
});

const sh = (...argv: string[]) =>
  runShell(
    {
      core,
      cwd: fx.dir,
      version: "0.0.0",
      exists: (p) => runtime.exists(p),
      readText: (p) => runtime.readFile(p).catch(() => undefined),
      isFile: async (p) => (await runtime.stat(p))?.isFile === true,
      realpath: (p) => runtime.realpath(p).catch(() => p),
      grep: grepFiles(runtime, provider, webStructures),
    },
    argv,
  );

describe("outline of structure-only files", () => {
  test("CSS in the Tailwind 4 style: at-rules as parents, custom properties, no declarations", async () => {
    const out = await sh("outline", "src/app.css");
    expect(out.code).toBe(0);
    golden("web-outline-css", out.stdout);
    expect(out.stdout).not.toContain("@apply");
    expect(out.stdout).not.toContain("font-weight");
    expect(out.stdout).not.toContain("rotate");
  });

  test("a broken CSS file: the recovered rules, no error", async () => {
    const out = await sh("outline", "src/broken.css");
    expect(out.code).toBe(0);
    golden("web-outline-css-broken", out.stdout);
    expect(out.stdout).toContain(".footer");
  });

  test("HTML: landmarks and elements with an id, no div soup", async () => {
    const out = await sh("outline", "index.html", "--depth", "3");
    expect(out.code).toBe(0);
    golden("web-outline-html", out.stdout);
    expect(out.stdout).not.toMatch(/\bdiv\b(?!#)/);
  });

  test("JSON with comments and trailing commas (tsconfig)", async () => {
    const out = await sh("outline", "tsconfig.json", "--depth", "3");
    expect(out.code).toBe(0);
    golden("web-outline-tsconfig", out.stdout);
  });

  test("JSON: objects in arrays by index, scalars not listed, the depth rule", async () => {
    const out = await sh("outline", "public/manifest.json");
    expect(out.code).toBe(0);
    golden("web-outline-manifest", out.stdout);
  });

  test("a big lock file stays within the line cap and is fast", async () => {
    const packages: Record<string, unknown> = {};
    for (let i = 0; i < 1500; i++)
      packages[`node_modules/pkg-${i}`] = {
        version: `1.${i}.0`,
        integrity: `sha512-${"a".repeat(80)}`,
        dependencies: { a: "^1", b: "^2" },
      };
    const text = JSON.stringify({ name: "x", lockfileVersion: 3, packages }, null, 2);
    expect(text.split("\n").length).toBeGreaterThan(10_000);
    writeFileSync(join(fx.dir, "package-lock.json"), text);
    const started = Date.now();
    const out = await sh("outline", "package-lock.json");
    expect(Date.now() - started).toBeLessThan(1000);
    const lines = out.stdout.trimEnd().split("\n");
    expect(lines.length).toBeLessThanOrEqual(303);
    expect(lines.at(-2)).toStartWith("+1203 more symbols from line");
  });
});

describe("guards", () => {
  test("a minified file gets no structure: one error line for outline, plain hits in grep", async () => {
    const rules = Array.from({ length: 400 }, (_, i) => `.m${i}{color:red}`).join("");
    writeFileSync(join(fx.dir, "src/app.min.css"), `${rules}\n`);
    const out = await sh("outline", "src/app.min.css");
    expect(out.code).toBe(1);
    expect(out.stderr).toBe(
      "src/app.min.css — no structure for a minified file (1 line, 6 KB); read it in parts",
    );
    const hits = await sh("grep", "-F", ".m7{", "src/app.min.css");
    expect(hits.code).toBe(0);
    expect(hits.stdout).toContain("(no symbols for 1 file; their hits are shown without them)");
  });

  test("a file over 2 MB gets no structure", async () => {
    writeFileSync(join(fx.dir, "big.json"), `[${'"x",\n'.repeat(450_000)}"y"]\n`);
    const out = await sh("outline", "big.json");
    expect(out.code).toBe(1);
    expect(out.stderr).toMatch(/^big\.json — no structure for a file over 2 MB \(2\.\d MB\)/);
  });
});

describe("at and grep", () => {
  test("at: the rule in its media query, the element in its section, the JSON key path", async () => {
    const out = await sh("at", "src/app.css:29", "index.html:17", "tsconfig.json:7", "--no-body");
    expect(out.code).toBe(0);
    golden("web-at", out.stdout);
    expect(out.stdout).toContain(
      "src/app.css:29 → .btn-primary:hover, .btn-primary:focus-visible (lines 27-30) in @media (min-width: 640px) (lines 26-31)",
    );
    expect(out.stdout).toContain('tsconfig.json:7 → compilerOptions.paths["@/*"] (lines 7-7)');
  });

  test("at with the source of a CSS rule", async () => {
    const out = await sh("at", "src/app.css:11");
    expect(out.code).toBe(0);
    golden("web-at-body", out.stdout);
  });

  test("grep: a class in TSX and in CSS and HTML, each under its place", async () => {
    const out = await sh("grep", "btn-primary");
    expect(out.code).toBe(0);
    golden("web-grep-class", out.stdout);
    expect(out.stdout).toContain("  function Button (lines 3-5)");
    expect(out.stdout).toContain("  .btn-primary (lines 9-12) in @layer components");
  });
});

describe("other commands on a structure-only file", () => {
  const reason =
    "not available for .css files: groot reads only their structure (outline, at, grep)";

  test("check and a name with a CSS place say one short sentence", async () => {
    const check = await sh("check", "src/app.css");
    expect(check.code).toBe(1);
    expect(check.stderr).toBe(`src/app.css — ${reason}`);
    const def = await sh("def", "btn", "src/app.css:9");
    expect(def.code).toBe(1);
    expect(def.stderr).toBe(reason);
  });

  test("the supported list of `no provider` does not name them", async () => {
    writeFileSync(join(fx.dir, "notes.txt"), "x\n");
    const out = await sh("outline", "notes.txt");
    expect(out.stderr).toBe(
      "no provider for .txt (supported: .ts .mts .cts .tsx .js .mjs .cjs .jsx)",
    );
  });

  test("an HTML page that names a TS function still counts as not checked", async () => {
    const out = await sh("refs", "formatTitle");
    expect(out.code).toBe(0);
    expect(out.stdout).toContain("(also 1 text mention in 1 .html file, not checked)");
  });
});

describe("status", () => {
  test("lists the structure-only languages with the bundled grammar", async () => {
    const out = await sh("status");
    expect(out.code).toBe(0);
    for (const [label, grammar, version] of [
      ["CSS", "tree-sitter-css", "0.25.0"],
      ["HTML", "tree-sitter-html", "0.23.2"],
      ["JSON", "tree-sitter-json", "0.24.8"],
    ])
      expect(out.stdout).toMatch(
        new RegExp(
          `\\n${label} \\(structure only: outline, at, grep\\)\\n  ${grammar}  parser · ${version} · bundled · \\S+/grammars/${grammar}\\.wasm\\n`,
        ),
      );
  });
});

describe("lazy load", () => {
  test("a TS-only call does not load the parser", () => {
    const script = `
      import { createToolCore } from "./src/core/tool-core";
      import { createTsProvider } from "./src/providers/ts";
      import { webStructures } from "./src/providers/web";
      import { treeSitterLoaded } from "./src/providers/web/tree-sitter";
      import { detectRuntime } from "./src/runtime";
      import { allTools } from "./src/tools";
      const runtime = detectRuntime();
      const logger = { error() {}, warn() {}, info() {}, debug() {} };
      const core = createToolCore({ runtime, logger, providers: [createTsProvider({ logger })], structures: webStructures, tools: allTools });
      const ts = await core.run("outline", { file: ${JSON.stringify(join(fx.dir, "src/format.ts"))} }, { root: ${JSON.stringify(fx.dir)} });
      const before = treeSitterLoaded();
      await core.run("outline", { file: ${JSON.stringify(join(fx.dir, "src/app.css"))} }, { root: ${JSON.stringify(fx.dir)} });
      await core.dispose();
      console.error(JSON.stringify({ ts: ts.isError === true, before, after: treeSitterLoaded() }));
    `;
    const res = spawnSync("bun", ["-e", script], { cwd: root, encoding: "utf8" });
    expect(JSON.parse(res.stderr.trim().split("\n").at(-1) ?? "{}")).toEqual({
      ts: false,
      before: false,
      after: true,
    });
  });
});
