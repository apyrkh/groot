// S12 (code-actions proposal): which import code actions the engines offer, and what they return.
// Throwaway. Usage: bun spikes/s12-code-actions.ts <ts-ls|tsgo|basedpyright|jdtls|all>
// Builds tiny fixtures in spikes/.cache/s12 (gitignored): a path alias, a barrel, an ambiguous
// name (two modules export `format`), an unused import and unsorted imports. Asks for
// `textDocument/codeAction` with each import kind, the quickfixes per diagnostic, and
// `codeAction/resolve` when an action has no edit. Server requests (`workspace/applyEdit`) are
// recorded, not applied. Writes spikes/results/s12-code-actions.json.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CAPABILITIES, type Json, LspClient } from "./lib/lsp.ts";

const SPIKES = import.meta.dirname;
const REPO = join(SPIKES, "..");
const WORK = join(SPIKES, ".cache/s12");
const BIN = join(REPO, "node_modules/.bin");
const JDK =
  process.env.S7_JAVA_HOME ?? "/opt/homebrew/opt/openjdk@25/libexec/openjdk.jdk/Contents/Home";
const WHICH = process.argv[2] ?? "all";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Srv = "ts-ls" | "tsgo" | "basedpyright" | "jdtls";
const ALL: Srv[] = ["ts-ls", "tsgo", "basedpyright", "jdtls"];

const FIXTURES: Record<"ts" | "py" | "java", Record<string, string>> = {
  ts: {
    "package.json": `{"name":"s9","type":"module"}\n`,
    "tsconfig.json": `{"compilerOptions":{"strict":true,"module":"esnext","moduleResolution":"bundler","target":"es2022","noEmit":true,"baseUrl":".","paths":{"@/*":["src/*"]}},"include":["src"]}\n`,
    "src/lib/date.ts": `export const format = (d: Date) => d.toISOString();\nexport const parse = (s: string) => new Date(s);\n`,
    "src/lib/money.ts": `export const format = (n: number) => n.toFixed(2);\n`,
    "src/lib/index.ts": `export * from "./date";\n`,
    "src/util/slug.ts": `export const slugify = (s: string) => s.toLowerCase();\n`,
    "src/user.ts": `export interface User { name: string }\n`,
    // Missing: slugify (one candidate), User (type only), format (two candidates), parse (direct or barrel).
    // Unused: zeta. Unsorted: b before a.
    "src/app.ts": `import { zeta } from "./zeta";\nimport { b } from "./b";\nimport { a } from "./a";\n\nexport const run = (u: User) => slugify(u.name) + format(new Date()) + parse("x") + a + b;\n`,
    "src/a.ts": `export const a = 1;\n`,
    "src/b.ts": `export const b = 2;\n`,
    "src/zeta.ts": `export const zeta = 3;\n`,
    // A file deep in the tree: does the server pick the alias or a relative path?
    "src/features/deep/page.ts": `export const p = slugify("A");\n`,
  },
  py: {
    "pyproject.toml": `[project]\nname = "s9"\nversion = "0"\n`,
    "pkg/__init__.py": ``,
    "pkg/util.py": `def slugify(s: str) -> str:\n    return s.lower()\n`,
    "pkg/date.py": `def fmt(d) -> str:\n    return str(d)\n`,
    "pkg/money.py": `def fmt(n) -> str:\n    return str(n)\n`,
    "pkg/app.py": `import sys\nimport os\n\nX = slugify("A") + fmt(1)\n`,
  },
  java: {
    "pom.xml": `<project xmlns="http://maven.apache.org/POM/4.0.0"><modelVersion>4.0.0</modelVersion><groupId>s9</groupId><artifactId>s9</artifactId><version>0</version><properties><maven.compiler.release>21</maven.compiler.release></properties></project>\n`,
    "src/main/java/app/util/Slug.java": `package app.util;\n\npublic class Slug {\n  public static String of(String s) { return s.toLowerCase(); }\n}\n`,
    "src/main/java/app/a/Fmt.java": `package app.a;\n\npublic class Fmt {}\n`,
    "src/main/java/app/b/Fmt.java": `package app.b;\n\npublic class Fmt {}\n`,
    "src/main/java/app/App.java": `package app;\n\nimport java.util.Map;\nimport java.util.ArrayList;\n\npublic class App {\n  String s = Slug.of("A");\n  Fmt f;\n  ArrayList<String> l;\n}\n`,
  },
};

const TARGETS = {
  ts: ["src/app.ts", "src/features/deep/page.ts"],
  py: ["pkg/app.py"],
  java: ["src/main/java/app/App.java"],
} as const;
const OPEN = {
  ts: ["src/app.ts", "src/features/deep/page.ts", "src/lib/date.ts"],
  py: ["pkg/app.py"],
  java: ["src/main/java/app/App.java"],
} as const;

const KINDS = [
  "source.organizeImports",
  "source.addMissingImports",
  "source.addMissingImports.ts",
  "source.removeUnusedImports",
  "source.removeUnusedImports.ts",
  "source.sortImports",
  "source.sortImports.ts",
  "source.removeUnused.ts",
  "source.fixAll.ts",
  "source.fixAll",
  "source",
];

function fixture(lang: keyof typeof FIXTURES, name: string): string {
  const root = join(WORK, name);
  rmSync(root, { recursive: true, force: true });
  for (const [rel, text] of Object.entries(FIXTURES[lang])) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  return root;
}

function launch(srv: Srv, root: string): LspClient {
  CAPABILITIES.workspace = {
    ...CAPABILITIES.workspace,
    workspaceEdit: { documentChanges: true },
  };
  CAPABILITIES.textDocument = {
    ...CAPABILITIES.textDocument,
    codeAction: {
      dynamicRegistration: false,
      isPreferredSupport: true,
      dataSupport: true,
      resolveSupport: { properties: ["edit"] },
      codeActionLiteralSupport: {
        codeActionKind: { valueSet: ["", "quickfix", "refactor", "source", "source.organizeImports"] },
      },
    },
  };
  switch (srv) {
    case "ts-ls":
      return new LspClient({
        cmd: join(BIN, "typescript-language-server"),
        args: ["--stdio"],
        cwd: root,
        rootDir: root,
        initializationOptions: {
          tsserver: { path: join(REPO, "node_modules/typescript-6/lib/tsserver.js") },
        },
      });
    case "tsgo":
      return new LspClient({
        cmd: join(REPO, "node_modules/@typescript/typescript-darwin-arm64/lib/tsc"),
        args: ["--lsp", "--stdio"],
        cwd: root,
        rootDir: root,
        pullDiagnostics: true,
      });
    case "basedpyright":
      return new LspClient({
        cmd: join(BIN, "basedpyright-langserver"),
        args: ["--stdio"],
        cwd: root,
        rootDir: root,
        configuration: {},
        pullDiagnostics: true,
      });
    case "jdtls":
      return new LspClient({
        cmd: "jdtls",
        args: ["-data", join(WORK, `jdtls-data-${Date.now()}`)],
        cwd: root,
        rootDir: root,
        env: { JAVA_HOME: JDK },
      });
  }
}

const langOf = (s: Srv) => (s === "ts-ls" || s === "tsgo" ? "ts" : s === "jdtls" ? "java" : "py");
const languageId = { ts: "typescript", py: "python", java: "java" } as const;

/** Edit summary: per file, `line:col "old"→"new"`. */
function summarize(root: string, edit: Json, read: (rel: string) => string): Json {
  if (edit == null) return null;
  const out: string[] = [];
  const rel = (u: string) => relative(root, fileURLToPath(u));
  const text = (uri: string, e: Json) => {
    let lines: string[] = [];
    try {
      lines = read(rel(uri)).split("\n");
    } catch {} // an edit for a file that does not exist yet
    const { start, end } = e.range;
    const old =
      start.line === end.line
        ? lines[start.line]?.slice(start.character, end.character)
        : `<${end.line - start.line} lines>`;
    return `${start.line + 1}:${start.character + 1} ${JSON.stringify(old)}→${JSON.stringify(e.newText)}`;
  };
  for (const [u, es] of Object.entries(edit.changes ?? {}))
    out.push(`${rel(u)}: ${(es as Json[]).map((e) => text(u, e)).join("; ")}`);
  for (const dc of edit.documentChanges ?? []) {
    if (dc.kind) out.push(`${dc.kind} op`);
    else
      out.push(
        `${rel(dc.textDocument.uri)}: ${dc.edits.map((e: Json) => text(dc.textDocument.uri, e)).join("; ")}`,
      );
  }
  return out;
}

async function run(srv: Srv): Promise<Json> {
  const lang = langOf(srv);
  const root = fixture(lang, srv);
  const read = (rel: string) => readFileSync(join(root, rel), "utf8");
  const c = launch(srv, root);
  const serverRequests: Json[] = [];
  const diags = new Map<string, Json[]>();
  c.onNotification((m) => {
    if (m.method === "workspace/applyEdit")
      serverRequests.push({ method: m.method, label: m.params?.label, edit: summarize(root, m.params?.edit, read) });
    else if (m.id !== undefined && m.method !== "workspace/configuration")
      serverRequests.push({ method: m.method, params: JSON.stringify(m.params ?? null).slice(0, 300) });
    // Key by path: servers spell `@` in the URI as `%40` or not.
    if (m.method === "textDocument/publishDiagnostics") diags.set(fileURLToPath(m.params.uri), m.params.diagnostics);
  });
  const res: Json = { server: srv };
  try {
    const ok = await Promise.race([c.initialize(), sleep(120_000).then(() => -1)]);
    if (ok < 0) return { ...res, error: "initialize failed or timed out" };
    res.serverInfo = c.initializeResult?.serverInfo ?? null;
    const caps = c.initializeResult?.capabilities ?? {};
    res.codeActionProvider = caps.codeActionProvider ?? null;
    res.executeCommands = caps.executeCommandProvider?.commands ?? null;
    for (const rel of OPEN[lang]) {
      c.notify("textDocument/didOpen", {
        textDocument: { uri: pathToFileURL(join(root, rel)).href, languageId: languageId[lang], version: 1, text: read(rel) },
      });
    }
    await sleep(lang === "java" ? 30_000 : 6_000);
    for (const rel of TARGETS[lang]) {
      const uri = pathToFileURL(join(root, rel)).href;
      const lines = read(rel).split("\n");
      const whole = { start: { line: 0, character: 0 }, end: { line: lines.length - 1, character: 0 } };
      // Push diagnostics, else pull.
      let pushed = diags.get(join(root, rel));
      if (!pushed) {
        const p = await c.request("textDocument/diagnostic", { textDocument: { uri } });
        pushed = p.result?.items ?? [];
      }
      const ds: Json[] = pushed ?? [];
      const file: Json = { diagnostics: ds.map((d: Json) => `${d.range.start.line + 1}:${d.range.start.character + 1} ${d.code ?? ""} ${String(d.message).slice(0, 80)}`) };
      const ask = async (only: string[] | undefined, diagnostics: Json[], range = whole) => {
        const t = performance.now();
        const r = await Promise.race([
          c.request("textDocument/codeAction", { textDocument: { uri }, range, context: { diagnostics, ...(only ? { only } : {}), triggerKind: 1 } }),
          sleep(20_000).then(() => ({ error: { message: "no answer in 20 s" } })),
        ]);
        if (r.error) return { error: String(r.error.message).slice(0, 160) };
        const acts: Json[] = [];
        for (const a of r.result ?? []) {
          const one: Json = { title: a.title, kind: a.kind ?? null };
          if (a.edit) one.edit = summarize(root, a.edit, read);
          if (a.command) one.command = typeof a.command === "string" ? a.command : a.command.command;
          if (!a.edit && a.data !== undefined && caps.codeActionProvider?.resolveProvider) {
            const rr = await c.request("codeAction/resolve", a);
            one.resolved = rr.error ? { error: rr.error.message } : summarize(root, rr.result?.edit, read);
          }
          acts.push(one);
        }
        return { ms: Math.round(performance.now() - t), actions: acts };
      };
      file.byKind = {};
      for (const k of KINDS) file.byKind[k] = await ask([k], ds);
      // Quickfix per diagnostic: the candidates for each missing name.
      file.quickfix = [];
      for (const d of ds) {
        file.quickfix.push({ diag: `${d.range.start.line + 1}:${d.range.start.character + 1} ${String(d.message).slice(0, 60)}`, ...(await ask(["quickfix"], [d], d.range)) });
      }
      res[rel] = file;
    }
    res.serverRequests = serverRequests;
  } finally {
    await c.shutdown();
  }
  return res;
}

const results: Json[] = [];
for (const s of WHICH === "all" ? ALL : [WHICH as Srv]) {
  const r = await run(s).catch((e) => ({ server: s, error: String(e) }));
  console.error(JSON.stringify(r, null, 2));
  results.push(r);
}
const out = join(SPIKES, "results/s12-code-actions.json");
let prev: Json[] = [];
try {
  prev = JSON.parse(readFileSync(out, "utf8"));
} catch {}
const merged = [...prev.filter((p) => !results.some((r) => r.server === p.server)), ...results];
// No local paths in the committed results.
writeFileSync(out, `${JSON.stringify(merged, null, 2).replaceAll(REPO, "<repo>")}\n`);
