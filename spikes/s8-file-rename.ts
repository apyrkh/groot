// S8 (file-rename proposal): which engines answer `workspace/willRenameFiles`, and with what edit.
// Throwaway. Usage: bun spikes/s8-file-rename.ts <ts-ls|tsgo|basedpyright|pyright|jdtls|all>
// Builds tiny fixtures in spikes/.cache/s8 (gitignored), declares the fileOperations client
// capability, records the static and dynamic fileOperations registrations, and asks for a file
// move and a folder move. Writes spikes/results/s8-file-rename.json. Nothing is written to disk
// by the servers' edits: the spike only reads them.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CAPABILITIES, LspClient, type Json } from "./lib/lsp.ts";

const SPIKES = import.meta.dirname;
const REPO = join(SPIKES, "..");
const WORK = join(SPIKES, ".cache/s8");
const BIN = join(REPO, "node_modules/.bin");
const JDK = process.env.S7_JAVA_HOME ?? "/opt/homebrew/opt/openjdk@25/libexec/openjdk.jdk/Contents/Home";
const WHICH = process.argv[2] ?? "all";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Srv = "ts-ls" | "tsgo" | "basedpyright" | "pyright" | "jdtls";
const ALL: Srv[] = ["ts-ls", "tsgo", "basedpyright", "pyright", "jdtls"];

const FIXTURES: Record<"ts" | "py" | "java", Record<string, string>> = {
  ts: {
    "package.json": `{"name":"s8","type":"module"}\n`,
    "tsconfig.json": `{"compilerOptions":{"strict":true,"module":"esnext","moduleResolution":"bundler","target":"es2022","noEmit":true},"include":["src"]}\n`,
    "src/util/math.ts": `export const add = (a: number, b: number) => a + b;\n`,
    "src/app.ts": `import { add } from "./util/math";\n// see util/math for add\nexport const three = add(1, 2);\n`,
    "src/deep/x.ts": `import { add } from "../util/math";\nexport const four = add(2, 2);\n`,
    "src/index.ts": `export * from "./util/math";\nexport { three } from "./app";\n`,
  },
  py: {
    "pyproject.toml": `[project]\nname = "s8"\nversion = "0"\n`,
    "pkg/__init__.py": ``,
    "pkg/util/__init__.py": ``,
    "pkg/util/mathx.py": `def add(a: int, b: int) -> int:\n    return a + b\n`,
    "pkg/app.py": `from pkg.util.mathx import add\nfrom pkg.util import mathx\nimport pkg.util.mathx\n\nTHREE = add(1, 2) + mathx.add(0, 0) + pkg.util.mathx.add(0, 0)\n`,
    "pkg/deep/__init__.py": ``,
    "pkg/deep/x.py": `from ..util.mathx import add\n\nFOUR = add(2, 2)\n`,
    "pkg/util/near.py": `from .mathx import add\n\nFIVE = add(2, 3)\n`,
    "pkg/lib/__init__.py": ``,
  },
  java: {
    "pom.xml": `<project xmlns="http://maven.apache.org/POM/4.0.0"><modelVersion>4.0.0</modelVersion><groupId>s8</groupId><artifactId>s8</artifactId><version>0</version><properties><maven.compiler.release>21</maven.compiler.release></properties></project>\n`,
    "src/main/java/app/util/MathX.java": `package app.util;\n\npublic class MathX {\n  public static int add(int a, int b) { return a + b; }\n}\n`,
    "src/main/java/app/App.java": `package app;\n\nimport app.util.MathX;\n\npublic class App {\n  int three = MathX.add(1, 2);\n}\n`,
    "src/main/java/app/lib/Keep.java": `package app.lib;\n\npublic class Keep {}\n`,
    "src/main/java/app/deep/X.java": `package app.deep;\n\npublic class X {\n  int four = app.util.MathX.add(2, 2);\n}\n`,
  },
};

// Per language: a move of a file no one imports, the file move, a pure file rename in place, and a folder move.
const MOVES = {
  ts: { lonely: ["src/deep/x.ts", "src/deep/y.ts"], move: ["src/util/math.ts", "src/lib/sum.ts"], inPlace: ["src/util/math.ts", "src/util/arith.ts"], folder: ["src/util", "src/helpers"], open: ["src/app.ts", "src/deep/x.ts", "src/index.ts", "src/util/math.ts"] },
  py: { lonely: ["pkg/deep/x.py", "pkg/deep/y.py"], move: ["pkg/util/mathx.py", "pkg/lib/summ.py"], inPlace: ["pkg/util/mathx.py", "pkg/util/arith.py"], folder: ["pkg/util", "pkg/helpers"], open: ["pkg/app.py", "pkg/deep/x.py", "pkg/util/near.py", "pkg/util/mathx.py"] },
  java: { lateDirNotified: ["src/main/java/app/util/MathX.java", "src/main/java/app/late2/MathX.java"], lateDir: ["src/main/java/app/util/MathX.java", "src/main/java/app/late/MathX.java"], emptyDir: ["src/main/java/app/util/MathX.java", "src/main/java/app/neu/MathX.java"], lonely: ["src/main/java/app/deep/X.java", "src/main/java/app/lib/X.java"], move: ["src/main/java/app/util/MathX.java", "src/main/java/app/lib/MathX.java"], inPlace: ["src/main/java/app/util/MathX.java", "src/main/java/app/util/Arith.java"], folder: ["src/main/java/app/util", "src/main/java/app/helpers"], open: ["src/main/java/app/App.java", "src/main/java/app/deep/X.java", "src/main/java/app/util/MathX.java"] },
} as const;

function fixture(lang: keyof typeof FIXTURES, name: string): string {
  const root = join(WORK, name);
  rmSync(root, { recursive: true, force: true });
  for (const [rel, text] of Object.entries(FIXTURES[lang])) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  // An empty package folder: is it enough for a move into it (jdtls)?
  if (lang === "java") mkdirSync(join(root, "src/main/java/app/neu"), { recursive: true });
  return root;
}

function launch(srv: Srv, root: string): LspClient {
  // groot-style client caps plus file operations and resource operations.
  CAPABILITIES.workspace = {
    ...CAPABILITIES.workspace,
    workspaceEdit: { documentChanges: true, resourceOperations: ["create", "rename", "delete"], failureHandling: "abort" },
    fileOperations: { dynamicRegistration: true, willRename: true, didRename: true },
    didChangeWatchedFiles: { dynamicRegistration: true },
  };
  switch (srv) {
    case "ts-ls":
      return new LspClient({ cmd: join(BIN, "typescript-language-server"), args: ["--stdio"], cwd: root, rootDir: root, initializationOptions: { tsserver: { path: join(REPO, "node_modules/typescript-6/lib/tsserver.js") } } });
    case "tsgo":
      return new LspClient({ cmd: join(REPO, "node_modules/@typescript/typescript-darwin-arm64/lib/tsc"), args: ["--lsp", "--stdio"], cwd: root, rootDir: root });
    case "basedpyright":
      return new LspClient({ cmd: join(BIN, "basedpyright-langserver"), args: ["--stdio"], cwd: root, rootDir: root, configuration: {} });
    case "pyright":
      // Upstream pyright, fetched once into spikes/.cache/s8-pyright (npm i pyright).
      return new LspClient({ cmd: join(WORK, "../s8-pyright/node_modules/.bin/pyright-langserver"), args: ["--stdio"], cwd: root, rootDir: root, configuration: {} });
    case "jdtls": {
      const data = join(WORK, `jdtls-data-${Date.now()}`);
      return new LspClient({ cmd: "jdtls", args: ["-data", data], cwd: root, rootDir: root, env: { JAVA_HOME: JDK } });
    }
  }
}

const langOf = (s: Srv) => (s === "ts-ls" || s === "tsgo" ? "ts" : s === "jdtls" ? "java" : "py");
const languageId = { ts: "typescript", py: "python", java: "java" } as const;

/** Edit summary: per file, the edits as `line:col old→new`, and resource ops. */
function summarize(root: string, edit: Json, read: (rel: string) => string): Json {
  if (edit == null) return null;
  const out: string[] = [];
  const rel = (u: string) => relative(root, fileURLToPath(u));
  const text = (uri: string, e: Json) => {
    const lines = read(rel(uri)).split("\n");
    const { start, end } = e.range;
    const old = start.line === end.line ? lines[start.line]?.slice(start.character, end.character) : "<multi-line>";
    return `${start.line + 1}:${start.character + 1} ${JSON.stringify(old)}→${JSON.stringify(e.newText)}`;
  };
  for (const [u, es] of Object.entries(edit.changes ?? {})) out.push(`${rel(u)}: ${(es as Json[]).map((e) => text(u, e)).join("; ")}`);
  for (const dc of edit.documentChanges ?? []) {
    if (dc.kind) out.push(`${dc.kind} ${dc.oldUri ? `${rel(dc.oldUri)} → ${rel(dc.newUri)}` : rel(dc.uri)}`);
    else out.push(`${rel(dc.textDocument.uri)}: ${dc.edits.map((e: Json) => text(dc.textDocument.uri, e)).join("; ")}`);
  }
  return out;
}

async function run(srv: Srv): Promise<Json> {
  const lang = langOf(srv);
  const root = fixture(lang, srv);
  const read = (rel: string) => readFileSync(join(root, rel), "utf8");
  const c = launch(srv, root);
  const registrations: Json[] = [];
  c.onNotification((m) => {
    if (m.method === "client/registerCapability") for (const r of m.params?.registrations ?? []) if (/fileOperations|RenameFiles/i.test(r.method)) registrations.push({ method: r.method, options: r.registerOptions });
  });
  const res: Json = { server: srv };
  try {
    const ok = await Promise.race([c.initialize(), sleep(120_000).then(() => -1)]);
    if (ok < 0) return { ...res, error: "initialize failed or timed out" };
    res.serverInfo = c.initializeResult?.serverInfo ?? null;
    res.staticFileOperations = c.initializeResult?.capabilities?.workspace?.fileOperations ?? null;
    for (const rel of MOVES[lang].open) c.didOpen(pathToFileURL(join(root, rel)).href, read(rel));
    // didOpen of the spike client says "typescript": re-open with the right id.
    if (lang !== "ts") {
      for (const rel of MOVES[lang].open) {
        const uri = pathToFileURL(join(root, rel)).href;
        c.notify("textDocument/didClose", { textDocument: { uri } });
        c.notify("textDocument/didOpen", { textDocument: { uri, languageId: languageId[lang], version: 2, text: read(rel) } });
      }
    }
    await sleep(lang === "java" ? 25_000 : 5_000);
    res.dynamicRegistrations = registrations;
    for (const kind of ["lateDirNotified", "lateDir", "emptyDir", "lonely", "move", "inPlace", "folder"] as const) {
        if (!(kind in MOVES[lang])) continue;
      // A folder made after the server started, with no file event: what an agent's mkdir gives.
      if (kind === "lateDirNotified") {
        mkdirSync(join(root, "src/main/java/app/late2"), { recursive: true });
        c.notify("workspace/didChangeWatchedFiles", { changes: [{ uri: pathToFileURL(join(root, "src/main/java/app/late2")).href, type: 1 }] });
        // No wait: the request follows the notification at once, as groot would send it.
      }
      if (kind === "lateDir") mkdirSync(join(root, "src/main/java/app/late"), { recursive: true });
      const [from, to] = (MOVES[lang] as Record<string, readonly string[]>)[kind] as [string, string];
      const params = { files: [{ oldUri: pathToFileURL(join(root, from)).href, newUri: pathToFileURL(join(root, to)).href }] };
      const t = performance.now();
      const r = await Promise.race([c.request("workspace/willRenameFiles", params), sleep(15_000).then(() => ({ error: { message: "no answer in 15 s" } }))]);
      res[kind] = r.error ? { error: String(r.error.message).slice(0, 160) } : { ms: Math.round(performance.now() - t), raw: r.result === null ? "null" : typeof r.result, edit: summarize(root, r.result, read) };
    }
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
const out = join(SPIKES, "results/s8-file-rename.json");
let prev: Json[] = [];
try {
  prev = JSON.parse(readFileSync(out, "utf8"));
} catch {}
const merged = [...prev.filter((p) => !results.some((r) => r.server === p.server)), ...results];
writeFileSync(out, `${JSON.stringify(merged, null, 2)}\n`);
