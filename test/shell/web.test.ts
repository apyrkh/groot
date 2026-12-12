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

  test("Tailwind 4 at-rules the grammar does not know: named from the source, no rule lost", async () => {
    const out = await sh("outline", "src/tailwind.css", "--depth", "3");
    expect(out.code).toBe(0);
    golden("web-outline-css-tailwind", out.stdout);
    expect(out.stdout).toContain('  2  @plugin "@tailwindcss/typography"\n');
    expect(out.stdout).toContain("  9  .after-source\n");
    expect(out.stdout).toContain("  27  .last\n");
  });

  test("more than 10 custom properties in one block: one line, listed at a larger depth", async () => {
    const out = await sh("outline", "src/theme.css");
    expect(out.code).toBe(0);
    golden("web-outline-css-properties", out.stdout);
    expect(out.stdout).toContain("\n    2-13  12 custom properties\n");
    const deep = await sh("outline", "src/theme.css", "--depth", "3");
    expect(deep.stdout).toContain("\n      13  --color-gray-12\n");
    // at and grep still name the property and its at-rule.
    const at = await sh("at", "src/theme.css:5", "--no-body");
    expect(at.stdout).toStartWith(
      "src/theme.css:5 → --color-gray-4 (lines 5-5) in @theme (lines 1-14)",
    );
  });

  test("a broken CSS file: the recovered rules and a note, no error", async () => {
    const out = await sh("outline", "src/broken.css");
    expect(out.code).toBe(0);
    golden("web-outline-css-broken", out.stdout);
    expect(out.stdout).toContain(".footer");
    expect(out.stdout).toContain("(parse errors near line 12: the structure may be incomplete)");
  });

  test("broken JSON: a note in outline, and in at at or after the error", async () => {
    // A missing `:` (line 3) moves `y` and `z` to the top level and loses `b`.
    writeFileSync(
      join(fx.dir, "broken.json"),
      '{\n  "a": {\n    "x" 1,\n    "y": 2\n  },\n  "b": 3\n}\n',
    );
    const note = "(parse errors near line 3: the structure may be incomplete)";
    const out = await sh("outline", "broken.json");
    expect(out.stdout.trimEnd().split("\n").at(-1)).toBe(note);
    expect((await sh("at", "broken.json:4")).stdout).toContain(note);
    expect((await sh("at", "broken.json:6")).stdout).toContain(note);
    expect((await sh("at", "broken.json:2")).stdout).not.toContain(note);
    // A trailing comma (JSONC) and Tailwind at-rules the grammar does not parse get no note.
    expect((await sh("outline", "tsconfig.json")).stdout).not.toContain("parse errors");
    writeFileSync(
      join(fx.dir, "steps.css"),
      '@import "tailwindcss" source("../src");\n@keyframes k {\n  16.4%, 50% { opacity: 0; }\n}\n.a { color: red }\n',
    );
    expect((await sh("outline", "steps.css")).stdout).not.toContain("parse errors");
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

  test("JSON: an array at the top level; items of a nested array by all their indexes", async () => {
    const out = await sh("outline", "public/list.json", "--depth", "3");
    expect(out.code).toBe(0);
    golden("web-outline-list", out.stdout);
    expect(out.stdout).toContain("  3  [1][0]\n");
    expect(out.stdout).toContain("  3  [1][1]\n");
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
  test("a file with a line over 50000 characters: one error line for outline and at, plain hits in grep", async () => {
    const rules = Array.from({ length: 4000 }, (_, i) => `.m${i}{color:red}`).join("");
    writeFileSync(join(fx.dir, "src/app.min.css"), `${rules}\n`);
    const out = await sh("outline", "src/app.min.css");
    expect(out.code).toBe(1);
    golden("web-outline-long-line", out.stderr);
    const at = await sh("at", "src/app.min.css:1");
    expect(at.code).toBe(1);
    expect(at.stderr).toContain("has a line over 50000 characters (minified or bundled)");
    const hits = await sh("grep", "-F", ".m7{", "src/app.min.css");
    expect(hits.code).toBe(0);
    expect(hits.stdout).toContain(
      "(no symbols for 1 file with a line over 50000 characters (minified or bundled): src/app.min.css; their hits are shown without them)",
    );
  });

  test("a file over 2 MB gets no structure", async () => {
    writeFileSync(join(fx.dir, "big.json"), `[${'"x",\n'.repeat(450_000)}"y"]\n`);
    const out = await sh("outline", "big.json");
    expect(out.code).toBe(1);
    golden("web-outline-large", out.stderr);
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

  test("at in a long JSON array: a window around the line, numbered", async () => {
    const files = Array.from({ length: 300 }, (_, i) => `    "src/file-${i + 21}.ts",`);
    const head = Array.from({ length: 18 }, (_, i) => `  "k${i + 2}": ${i},`);
    // `files` on lines 20-321.
    const text = ["{", ...head, '  "files": [', ...files, '    "last.ts"', "  ]", "}"];
    writeFileSync(join(fx.dir, "files.json"), `${text.join("\n")}\n`);
    const out = await sh("at", "files.json:150");
    expect(out.code).toBe(0);
    golden("web-at-window", out.stdout);
    const lines = out.stdout.split("\n");
    expect(lines.slice(0, 4)).toEqual([
      "files.json:150 → files (lines 20-322)",
      '  20    "files": [',
      "  … lines 21-129",
      '  130      "src/file-130.ts",',
    ]);
    expect(lines.at(-2)).toBe("  … lines 171-322; another place: groot at files.json:<line>");
  });

  test("at with the source of a CSS rule", async () => {
    const out = await sh("at", "src/app.css:11");
    expect(out.code).toBe(0);
    golden("web-at-body", out.stdout);
  });

  test("grep: a hit goes to the entry around the match when several share a line", async () => {
    const css = await sh("grep", "-F", "blue", "src/theme.css");
    expect(css.stdout).toContain(
      "  .b (lines 20-20)\n    20: .a { color: red } .b { color: blue }",
    );
    const json = await sh("grep", "-F", "deepest", "public/manifest.json");
    expect(json.stdout).toContain("  nested.deep.deeper.deepest (lines 8-8)\n");
    // at has a line only: the entry that holds the whole line.
    const at = await sh("at", "public/manifest.json:8", "--no-body");
    expect(at.stdout).toStartWith("public/manifest.json:8 → nested (lines 8-8)");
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
      const out = { ts: ts.isError === true, before, after: treeSitterLoaded() };
      // Not console.error: with FORCE_COLOR (a terminal run) it wraps the line in colour codes.
      process.stderr.write(JSON.stringify(ts.isError === true ? { ...out, answer: ts.content } : out) + "\\n");
    `;
    const res = spawnSync("bun", ["-e", script], { cwd: root, encoding: "utf8" });
    // A failure must explain itself: when the child printed no result, show how it ended.
    const last = (res.stderr ?? "").trim().split("\n").at(-1) ?? "";
    let got: unknown;
    try {
      got = JSON.parse(last);
    } catch {
      got = {
        status: res.status,
        signal: res.signal,
        error: res.error?.message,
        stderr: (res.stderr ?? "").slice(-2000),
      };
    }
    expect(got).toEqual({
      ts: false,
      before: false,
      after: true,
    });
  });
});
