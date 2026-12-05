// S19 (extra-server-spike): an extra language server through a generic path, on groot's own
// LSP client, tools and core. No product change: `src/` is imported, not edited.
// Usage: bun run build && bun spikes/s19-extra-server.ts [all|q1|combine|cost|sync|bad|q4|today] [runs=5]
// The scratch project and the servers live in spikes/.cache/s19/proj (npm install, network once).
// Throwaway: spike code may hold details that product code keeps in a provider.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { createToolCore, type ToolCore, type ToolSpec } from "../src/core/tool-core.ts";
import type { Logger } from "../src/logger.ts";
import type { ServerCaps } from "../src/lsp/caps.ts";
import { createTsProvider } from "../src/providers/ts/index.ts";
import type {
  Engine,
  EngineContext,
  EngineLocation,
  LanguageProvider,
  ReadinessConfig,
} from "../src/providers/types.ts";
import { detectRuntime } from "../src/runtime/index.ts";
import { allTools } from "../src/tools/index.ts";

const HERE = import.meta.dirname;
const REPO = join(HERE, "..");
const CACHE = join(HERE, ".cache", "s19");
const RESULT = join(HERE, "results", "s19-extra-server.json");
const FAKE = join(HERE, "s19", "fake-server.mjs");
const PHASE = process.argv[2] ?? "all";
const RUNS = Number(process.argv[3] ?? 5);
/** The prototype's wait for an extra server, from the start of the call (see the result text). */
const EXTRA_DEADLINE_MS = 1000;

// ---------------------------------------------------------------------------------------------
// The scratch project
// ---------------------------------------------------------------------------------------------

const FILES: Record<string, string> = {
  "package.json": `${JSON.stringify(
    {
      name: "s19-scratch",
      private: true,
      type: "module",
      devDependencies: {
        "cssmodules-language-server": "1.5.2",
        "css-variables-language-server": "2.8.4",
      },
    },
    null,
    2,
  )}\n`,
  ".gitignore": "node_modules\n",
  "tsconfig.json": `${JSON.stringify(
    {
      compilerOptions: {
        strict: true,
        jsx: "preserve",
        module: "ESNext",
        moduleResolution: "Bundler",
        target: "ES2022",
        noEmit: true,
        skipLibCheck: true,
      },
      include: ["src"],
    },
    null,
    2,
  )}\n`,
  "src/env.d.ts": `declare module "*.module.css" {
  const classes: { readonly [key: string]: string };
  export default classes;
}
declare namespace JSX {
  interface IntrinsicElements {
    [tag: string]: Record<string, unknown>;
  }
  interface Element {}
}
`,
  "src/tokens.css": `:root {
  --brand: #0a7;
  --space: 8px;
}
`,
  "src/Card.module.css": `/* The card box. */
.card {
  padding: var(--space);
  border: 1px solid var(--brand);
}
.title {
  color: var(--brand);
}
.card-header {
  display: flex;
}
@media (min-width: 600px) {
  .card {
    padding: 16px;
  }
}
`,
  "src/Card.tsx": `import styles from "./Card.module.css";

export interface CardProps {
  title: string;
}

export function Card({ title }: CardProps) {
  return (
    <div className={styles.card} style={{ color: "var(--brand)" }}>
      <div className={styles.cardHeader}>
        <h2 className={styles.title}>{title}</h2>
      </div>
      <p className={styles["card-header"]}>{styles.missing}</p>
    </div>
  );
}
`,
  "src/App.tsx": `import { Card } from "./Card";
import styles from "./Card.module.css";

export function App() {
  return (
    <main className={styles.card}>
      <Card title="hello" />
    </main>
  );
}
`,
};

function buildProject(): string {
  const dir = join(CACHE, "proj");
  mkdirSync(join(dir, "src"), { recursive: true });
  for (const [name, text] of Object.entries(FILES)) writeFileSync(join(dir, name), text);
  // Its own git root: else `groot` in the shell takes the checkout around it as the root.
  if (!existsSync(join(dir, ".git"))) execFileSync("git", ["init", "-q"], { cwd: dir });
  if (!existsSync(join(dir, "node_modules", ".bin", "cssmodules-language-server"))) {
    execFileSync("npm", ["install", "--no-audit", "--no-fund", "--ignore-scripts"], {
      cwd: dir,
      stdio: ["ignore", "ignore", "inherit"],
    });
  }
  return realpathSync(dir);
}

const PROJ = buildProject();

/** 1-based place of `sub` inside the first line that holds `needle`, one character in. */
function at(file: string, needle: string, sub = needle): { file: string; line: number; column: number } {
  const lines = (FILES[file] as string).split("\n");
  const i = lines.findIndex((l) => l.includes(needle));
  if (i < 0) throw new Error(`fixture: "${needle}" not in ${file}`);
  const col = (lines[i] as string).indexOf(needle) + needle.indexOf(sub);
  return { file, line: i + 1, column: col + 2 };
}
const lineOf = (file: string, needle: string) => at(file, needle).line;

// ---------------------------------------------------------------------------------------------
// The generic provider: name + extensions + command (the thin prototype)
// ---------------------------------------------------------------------------------------------

/** LSP wants a language id per document. Common knowledge, one table for every server. */
const LANGUAGE_IDS: Record<string, string> = {
  ".ts": "typescript",
  ".tsx": "typescriptreact",
  ".js": "javascript",
  ".jsx": "javascriptreact",
  ".css": "css",
  ".scss": "scss",
  ".less": "less",
  ".html": "html",
  ".json": "json",
};

interface ServerDecl {
  name: string;
  extensions: string[];
  /** A binary name (project `node_modules/.bin`, then PATH) or an absolute path. */
  command: string;
  args?: string[];
  initializationOptions?: unknown;
  /** The answer to every `workspace/configuration` item. */
  configuration?: unknown;
  readiness?: ReadinessConfig;
}

/** "Ready after initialize": groot's rule has no such setting, a zero cap is the nearest. */
const NO_WAIT: ReadinessConfig = { quietMs: 0, capMs: 0 };

function genericProvider(d: ServerDecl): LanguageProvider {
  const locate = async (ctx: EngineContext): Promise<EngineLocation> => {
    if (d.command.startsWith("/")) {
      return (await ctx.runtime.exists(d.command))
        ? { found: true, source: "config", path: d.command }
        : { found: false, checked: [d.command] };
    }
    const local = `${ctx.root}/node_modules/.bin/${d.command}`;
    if (await ctx.runtime.exists(local)) return { found: true, source: "project", path: local };
    const onPath = await ctx.runtime.which(d.command);
    if (onPath) return { found: true, source: "PATH", path: onPath };
    return { found: false, checked: ["node_modules/.bin", "PATH"], install: `npm i -D ${d.command}` };
  };
  const engine: Engine = {
    id: d.name,
    name: d.name,
    locate,
    async prepare(ctx) {
      const loc = await locate(ctx);
      if (!loc.found) throw new Error(`${d.name}: ${d.command} not found (${loc.checked.join(", ")})`);
      return {
        command: loc.path,
        args: d.args ?? [],
        initializationOptions: d.initializationOptions,
        configuration: () => d.configuration ?? null,
      };
    },
  };
  const ext = (path: string) => /\.[^./]+$/.exec(path)?.[0]?.toLowerCase() ?? "";
  return {
    id: d.name,
    label: d.name,
    engineLinks: [],
    extensions: d.extensions,
    rootMarkers: ["package.json"],
    projectMarkers: ["package.json"],
    ignoredDirs: ["node_modules", ".git"],
    readiness: d.readiness ?? NO_WAIT,
    languageIdFor: (path) => (d.extensions.includes(ext(path)) ? (LANGUAGE_IDS[ext(path)] ?? "plaintext") : undefined),
    projectKey: () => "",
    engines: async () => [engine],
  };
}

const CSS_MODULES: ServerDecl = {
  name: "cssmodules",
  extensions: [".ts", ".tsx", ".js", ".jsx", ".css"],
  command: "cssmodules-language-server",
};
const CSS_VARIABLES: ServerDecl = {
  name: "css-variables",
  extensions: [".css", ".scss", ".less", ".ts", ".tsx", ".js", ".jsx"],
  command: "css-variables-language-server",
  args: ["--stdio"],
  // The server's own defaults, from its README: it crashes at start on a null answer.
  configuration: {
    lookupFiles: ["**/*.less", "**/*.scss", "**/*.sass", "**/*.css"],
    blacklistFolders: ["**/.git", "**/node_modules", "**/dist", "**/build"],
  },
};
const fake = (mode: string): ServerDecl => ({
  name: `fake-${mode.replace(":", "-")}`,
  extensions: [".tsx"],
  command: mode === "missing" ? "no-such-server-s19" : (execFileSync("which", ["node"], { encoding: "utf8" }).trim()),
  args: mode === "missing" ? [] : [FAKE, mode],
});

// ---------------------------------------------------------------------------------------------
// Cores and the raw-request tool
// ---------------------------------------------------------------------------------------------

const runtime = detectRuntime();
const logLines: string[] = [];
const logger: Logger = {
  error: (m) => logLines.push(`error: ${m}`),
  warn: (m) => logLines.push(`warn: ${m}`),
  info: () => {},
  debug: () => {},
};

interface RawData {
  result?: unknown;
  error?: string;
  caps: ServerCaps;
  pid: number | undefined;
  /** Open, sync and the readiness wait. */
  readyMs: number;
  requestMs: number;
  warmingMs: number | undefined;
}

const rawTool = (name: string, readiness?: "file"): ToolSpec => ({
  name,
  ...(readiness ? { readiness } : {}),
  args: [
    { name: "file", type: "string", required: true },
    { name: "line", type: "integer", required: true },
    { name: "column", type: "integer", required: true },
    { name: "method", type: "string", required: true },
    { name: "extra", type: "string" },
  ],
  async run(ctx, args) {
    const t0 = performance.now();
    const server = await ctx.server(args.file as string);
    const t1 = performance.now();
    const params = {
      textDocument: { uri: ctx.toFileUri(server.path) },
      position: { line: (args.line as number) - 1, character: (args.column as number) - 1 },
      ...(args.extra ? JSON.parse(args.extra as string) : {}),
    };
    let result: unknown;
    let error: string | undefined;
    try {
      result = await server.handle.request(args.method as string, params, ctx.signal);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    const data: RawData = {
      ...(error === undefined ? { result } : { error }),
      caps: server.handle.caps,
      pid: server.handle.pid,
      readyMs: Math.round(t1 - t0),
      requestMs: Math.round(performance.now() - t1),
      warmingMs: server.warmingMs,
    };
    return { text: "", data };
  },
});

function mkCore(providers: LanguageProvider[], opts: { oneShot?: boolean } = {}): ToolCore {
  return createToolCore({
    runtime,
    logger,
    providers,
    tools: [...allTools, rawTool("raw"), rawTool("raw_file", "file")],
    version: "s19",
    oneShot: opts.oneShot ?? true,
  });
}
const tsProvider = () => createTsProvider({ engine: undefined, serverPath: undefined, logger });

type Place = { file: string; line: number; column: number };
interface Asked {
  ms: number;
  data?: RawData;
  /** The core's own error text (the server did not start, the file is not claimed, ...). */
  failed?: string;
}

async function ask(
  core: ToolCore,
  method: string,
  p: Place,
  o: { extra?: unknown; tool?: string; signal?: AbortSignal } = {},
): Promise<Asked> {
  const t0 = performance.now();
  const r = await core.run(
    o.tool ?? "raw",
    { file: p.file, line: p.line, column: p.column, method, ...(o.extra ? { extra: JSON.stringify(o.extra) } : {}) },
    { root: PROJ, ...(o.signal ? { signal: o.signal } : {}) },
  );
  const ms = Math.round(performance.now() - t0);
  return r.isError ? { ms, failed: redact(r.text) } : { ms, data: r.data as RawData };
}

const HOME = process.env.HOME ?? "\0";
const tilde = (path: string) => (path.startsWith(HOME) ? `~${path.slice(HOME.length)}` : path);
const redact = (s: string) => {
  let out = s;
  for (const [path, name] of [[PROJ, "<proj>"], [realpathSync(REPO), "<repo>"]] as const)
    out = out.replaceAll(path, name).replaceAll(tilde(path), name);
  return out.replaceAll(HOME, "~");
};
const redactDeep = <T>(v: T): T => JSON.parse(redact(JSON.stringify(v)));

/** `tolerant`: a bare absolute path where a `file:` URI belongs is read as that file. */
function placesOf(result: unknown, tolerant = false): Place[] {
  const list = result === null || result === undefined ? [] : Array.isArray(result) ? result : [result];
  return list.map((l: Record<string, any>) => {
    const uri = l.targetUri ?? l.uri;
    const range = l.targetSelectionRange ?? l.range;
    let file: string;
    try {
      file = relative(PROJ, runtime.fromFileUri(uri));
    } catch {
      file = tolerant && String(uri).startsWith("/") ? relative(PROJ, uri) : `(not a file URI) ${uri}`;
    }
    return { file, line: range.start.line + 1, column: range.start.character + 1 };
  });
}
function hoverText(result: unknown): string {
  const c = (result as { contents?: unknown } | null)?.contents;
  const one = (x: unknown): string => (typeof x === "string" ? x : ((x as { value?: string } | null)?.value ?? ""));
  return (Array.isArray(c) ? c.map(one).join("\n") : one(c)).trim();
}
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] as number;
const mb = (bytes: number | undefined) => (bytes === undefined ? null : Math.round(bytes / 1048576));
async function rssOf(pid: number | undefined): Promise<number | null> {
  if (pid === undefined) return null;
  return mb((await runtime.processTreeRss([pid])).get(pid));
}
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const say = (s: string) => process.stderr.write(`${s}\n`);

// ---------------------------------------------------------------------------------------------
// Question 1 (and 4): one server alone, standard requests only
// ---------------------------------------------------------------------------------------------

type Expect =
  | { kind: "place"; file: string; line: number }
  | { kind: "hover"; includes: string }
  | { kind: "some" }
  | { kind: "nothing"; why: string };

interface Probe {
  id: string;
  method: string;
  at: Place;
  extra?: unknown;
  expect: Expect;
  /** The groot tool an agent would use, with its arguments. */
  tool?: [string, Record<string, unknown>];
}

const CAP_OF: Record<string, keyof ServerCaps> = {
  "textDocument/definition": "definition",
  "textDocument/hover": "hover",
  "textDocument/references": "references",
  "textDocument/rename": "rename",
  "textDocument/documentSymbol": "documentSymbol",
  "textDocument/diagnostic": "pullDiagnostics",
};

function verdict(p: Probe, a: Asked): string {
  if (a.failed) return `failed: ${a.failed.split("\n")[0]}`;
  const d = a.data as RawData;
  const cap = CAP_OF[p.method];
  if (cap && !d.caps[cap]) return "unsupported (not in the capabilities)";
  if (d.error) return /Unhandled method|-32601/.test(d.error) ? "unsupported (method error)" : `error: ${d.error}`;
  if (p.expect.kind === "hover") {
    const t = hoverText(d.result);
    return t === "" ? "empty" : t.includes(p.expect.includes) ? "works" : "wrong";
  }
  if (p.expect.kind === "some") {
    return d.result === null || (Array.isArray(d.result) && d.result.length === 0) ? "empty" : "works";
  }
  const places = placesOf(d.result);
  if (p.expect.kind === "nothing") return places.length === 0 ? `empty (right: ${p.expect.why})` : "wrong (an answer where none is right)";
  const e = p.expect;
  if (places.length === 0) return "empty";
  if (places.some((x) => x.file === e.file && x.line === e.line)) return "works";
  // The right file, but as a bare path where LSP wants a `file:` URI.
  if (places.some((x) => x.file.startsWith("(not a file URI)") && x.file.endsWith(e.file) && x.line === e.line))
    return "wrong shape (the right file as a bare path, not a file: URI)";
  return "wrong";
}

const symTool = (name: string, p: Place, symbol: string, more: Record<string, unknown> = {}): [string, Record<string, unknown>] => [
  name,
  { file: p.file, line: p.line, symbol, ...more },
];

function cssModulesProbes(): Probe[] {
  const card = at("src/Card.tsx", "styles.card}", "card");
  const header = at("src/Card.tsx", "styles.cardHeader", "cardHeader");
  const bracket = at("src/Card.tsx", 'styles["card-header"]', "card-header");
  const missing = at("src/Card.tsx", "styles.missing", "missing");
  const importPath = at("src/Card.tsx", '"./Card.module.css"', "Card.module");
  const tsName = at("src/App.tsx", "<Card title", "Card");
  const rule = at("src/Card.module.css", ".card {", "card");
  const css = "src/Card.module.css";
  return [
    { id: "def styles.card", method: "textDocument/definition", at: card, expect: { kind: "place", file: css, line: lineOf(css, ".card {") }, tool: symTool("lsp_definition", card, "card") },
    { id: "def styles.cardHeader (camel case of .card-header)", method: "textDocument/definition", at: header, expect: { kind: "place", file: css, line: lineOf(css, ".card-header") } },
    { id: 'def styles["card-header"]', method: "textDocument/definition", at: bracket, expect: { kind: "place", file: css, line: lineOf(css, ".card-header") } },
    { id: "def styles.missing (no such class)", method: "textDocument/definition", at: missing, expect: { kind: "nothing", why: "no such class" } },
    { id: "def on the import path", method: "textDocument/definition", at: importPath, expect: { kind: "place", file: css, line: 1 }, tool: ["lsp_definition", { file: importPath.file, line: importPath.line, column: importPath.column }] },
    { id: "def Card (a TypeScript symbol)", method: "textDocument/definition", at: tsName, expect: { kind: "nothing", why: "not a CSS Modules name" } },
    { id: "hover styles.card", method: "textDocument/hover", at: card, expect: { kind: "hover", includes: "padding" }, tool: symTool("lsp_hover", card, "card") },
    { id: "hover Card (a TypeScript symbol)", method: "textDocument/hover", at: tsName, expect: { kind: "nothing", why: "not a CSS Modules name" } },
    { id: "references of styles.card (from TSX)", method: "textDocument/references", at: card, extra: { context: { includeDeclaration: true } }, expect: { kind: "some" }, tool: symTool("lsp_references", card, "card") },
    { id: "references of .card (from the CSS rule)", method: "textDocument/references", at: rule, extra: { context: { includeDeclaration: true } }, expect: { kind: "some" }, tool: symTool("lsp_references", rule, "card") },
    { id: "rename styles.card (dry)", method: "textDocument/rename", at: card, extra: { newName: "box" }, expect: { kind: "some" }, tool: symTool("lsp_rename", card, "card", { newName: "box", dryRun: true }) },
    { id: "document symbols of the CSS Module", method: "textDocument/documentSymbol", at: { file: css, line: 1, column: 1 }, expect: { kind: "some" }, tool: ["outline", { file: css }] },
    { id: "document symbols of the TSX file", method: "textDocument/documentSymbol", at: { file: "src/Card.tsx", line: 1, column: 1 }, expect: { kind: "some" } },
    { id: "diagnostics of the TSX file (styles.missing)", method: "textDocument/diagnostic", at: { file: "src/Card.tsx", line: 1, column: 1 }, expect: { kind: "some" }, tool: ["lsp_diagnostics", { files: ["src/Card.tsx"] }] },
  ];
}

function cssVariablesProbes(): Probe[] {
  const inModule = at("src/Card.module.css", "color: var(--brand)", "--brand");
  const inTsx = at("src/Card.tsx", '"var(--brand)"', "--brand");
  const decl = at("src/tokens.css", "--brand: #0a7", "--brand");
  const tokens = "src/tokens.css";
  return [
    { id: "def var(--brand) in the CSS Module", method: "textDocument/definition", at: inModule, expect: { kind: "place", file: tokens, line: lineOf(tokens, "--brand") }, tool: ["lsp_definition", { file: inModule.file, line: inModule.line, column: inModule.column }] },
    { id: "def var(--brand) in a TSX string", method: "textDocument/definition", at: inTsx, expect: { kind: "place", file: tokens, line: lineOf(tokens, "--brand") } },
    { id: "hover var(--brand) in the CSS Module", method: "textDocument/hover", at: inModule, expect: { kind: "hover", includes: "#0a7" }, tool: ["lsp_hover", { file: inModule.file, line: inModule.line, column: inModule.column }] },
    { id: "hover var(--brand) in a TSX string", method: "textDocument/hover", at: inTsx, expect: { kind: "hover", includes: "#0a7" } },
    { id: "def Card (a TypeScript symbol)", method: "textDocument/definition", at: at("src/App.tsx", "<Card title", "Card"), expect: { kind: "nothing", why: "not a CSS variable" } },
    { id: "references of --brand (from its definition)", method: "textDocument/references", at: decl, extra: { context: { includeDeclaration: true } }, expect: { kind: "some" }, tool: ["lsp_references", { file: decl.file, line: decl.line, column: decl.column }] },
    { id: "rename --brand (dry)", method: "textDocument/rename", at: decl, extra: { newName: "--accent" }, expect: { kind: "some" } },
    { id: "document symbols of tokens.css", method: "textDocument/documentSymbol", at: { file: tokens, line: 1, column: 1 }, expect: { kind: "some" }, tool: ["outline", { file: tokens }] },
    { id: "diagnostics of the CSS Module", method: "textDocument/diagnostic", at: { file: "src/Card.module.css", line: 1, column: 1 }, expect: { kind: "some" } },
  ];
}

async function probeServer(decl: ServerDecl, probes: Probe[]) {
  say(`== ${decl.name}: standard requests only`);
  const first = probes[0] as Probe;
  // Cold: a new core and server per run; the first answer, then the stop.
  const cold: number[] = [];
  const stop: number[] = [];
  const coldVerdicts: string[] = [];
  const rightAfter: number[] = [];
  let caps: ServerCaps | undefined;
  for (let i = 0; i < RUNS; i++) {
    const core = mkCore([genericProvider(decl)]);
    const start = performance.now();
    let a = await ask(core, first.method, first.at);
    cold.push(a.ms);
    coldVerdicts.push(verdict(first, a));
    caps ??= a.data?.caps;
    // A server may load in the background and say nothing: ask again until the answer is right.
    while (verdict(first, a) !== "works" && performance.now() - start < 5000) {
      await sleep(20);
      a = await ask(core, first.method, first.at);
    }
    rightAfter.push(verdict(first, a) === "works" ? Math.round(performance.now() - start) : -1);
    const t0 = performance.now();
    await core.dispose();
    stop.push(Math.round(performance.now() - t0));
  }
  // The same cold call under the readiness numbers of the TypeScript provider.
  const tsNumbers = mkCore([genericProvider({ ...decl, readiness: { quietMs: 500, capMs: 15_000 } })]);
  const waited = await ask(tsNumbers, first.method, first.at);
  await tsNumbers.dispose();

  const core = mkCore([genericProvider(decl)]);
  for (let i = 0; i < 50 && verdict(first, await ask(core, first.method, first.at)) !== "works"; i++) await sleep(20);
  const rows = [];
  let pid: number | undefined;
  for (const p of probes) {
    const a = await ask(core, p.method, p.at, { extra: p.extra, tool: p.method.endsWith("documentSymbol") ? "raw_file" : "raw" });
    pid ??= a.data?.pid;
    const warm = [a.ms];
    for (let i = 1; i < RUNS; i++) warm.push((await ask(core, p.method, p.at, { extra: p.extra })).ms);
    let tool: { name: string; ms: number; isError: boolean; text: string } | undefined;
    if (p.tool) {
      const t0 = performance.now();
      const r = await core.run(p.tool[0], p.tool[1], { root: PROJ });
      tool = { name: p.tool[0], ms: Math.round(performance.now() - t0), isError: r.isError === true, text: redact(r.text) };
    }
    const row = {
      id: p.id,
      method: p.method,
      verdict: verdict(p, a),
      warmMs: median(warm),
      answer: a.data?.error ?? (p.method.endsWith("hover") ? hoverText(a.data?.result) : p.method.endsWith("documentSymbol") || p.method.endsWith("rename") || p.method.endsWith("diagnostic") ? a.data?.result : placesOf(a.data?.result)),
      ...(tool ? { grootTool: tool } : {}),
    };
    rows.push(row);
    say(`  ${row.verdict.padEnd(62)} ${String(row.warmMs).padStart(5)} ms  ${p.id}${tool ? `  [${tool.name}: ${tool.ms} ms${tool.isError ? ", error" : ""}]` : ""}`);
  }
  // What groot's other commands do with this server alone.
  const others: Record<string, unknown> = {};
  for (const [name, args] of [
    ["lsp_workspace_symbol", { query: "card" }],
    ["symbol_brief", { file: first.at.file, line: first.at.line, column: first.at.column }],
  ] as const) {
    const t0 = performance.now();
    const r = await core.run(name, args, { root: PROJ });
    others[name] = { ms: Math.round(performance.now() - t0), isError: r.isError === true, text: redact(r.text) };
  }
  const rss = await rssOf(pid);
  await core.dispose();
  const out = {
    command: decl.command,
    args: decl.args ?? [],
    configuration: decl.configuration ?? null,
    capabilities: caps,
    coldFirstAnswerMs: { runs: cold, median: median(cold) },
    coldFirstAnswerVerdicts: coldVerdicts,
    coldFirstRightAnswerMs: { runs: rightAfter, median: median(rightAfter) },
    stopMs: { runs: stop, median: median(stop) },
    rssMb: rss,
    readiness: {
      note: "the server sends no progress and may send no diagnostics, so groot's rule never sees it ready",
      withTypeScriptNumbers: { quietMs: 500, capMs: 15_000, coldFirstAnswerMs: waited.ms, waitedMs: waited.data?.readyMs, warmingNoteMs: waited.data?.warmingMs },
      withZeroCap: { coldFirstAnswerMs: median(cold) },
    },
    requests: rows,
    otherCommands: others,
  };
  say(`  cold first answers: ${coldVerdicts.join(", ")}; first right answer after ${rightAfter.join(", ")} ms`);
  say(`  cold ${out.coldFirstAnswerMs.median} ms, stop ${out.stopMs.median} ms, RSS ${rss} MB, with TS readiness numbers ${waited.ms} ms`);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Question 2: combine two servers on one file
// ---------------------------------------------------------------------------------------------

interface Answer {
  server: string;
  /** A place as `file:line:col`, or a hover text. */
  items: string[];
}
const key = (p: Place) => `${p.file}:${p.line}:${p.column}`;
const lineKey = (s: string) => s.replace(/:\d+$/, "");

const combiners: Record<string, (answers: Answer[]) => { lines: string[]; shown: string[] }> = {
  "all, labelled by server": (answers) => {
    const lines = answers.flatMap((a) => a.items.map((i) => `[${a.server}] ${i}`));
    return { lines, shown: answers.flatMap((a) => a.items) };
  },
  "priority: typescript first": (answers) => {
    const a = answers.find((x) => x.items.length > 0);
    return { lines: a?.items ?? [], shown: a?.items ?? [] };
  },
  "priority: extra server first": (answers) => {
    const a = [...answers].reverse().find((x) => x.items.length > 0);
    return { lines: a?.items ?? [], shown: a?.items ?? [] };
  },
  "merged by place, labelled": (answers) => {
    const by = new Map<string, { item: string; servers: string[] }>();
    for (const a of answers)
      for (const i of a.items) {
        const k = /:\d+:\d+$/.test(i) ? lineKey(i) : i;
        const e = by.get(k) ?? { item: i, servers: [] };
        if (!e.servers.includes(a.server)) e.servers.push(a.server);
        by.set(k, e);
      }
    const all = [...by.values()];
    return { lines: all.map((e) => `[${e.servers.join(", ")}] ${e.item}`), shown: all.map((e) => e.item) };
  },
};

async function combine() {
  say("== combine: typescript + cssmodules on one position");
  const css = "src/Card.module.css";
  const cases: { id: string; method: "definition" | "hover"; at: Place; want: string | null }[] = [
    { id: "def styles.card", method: "definition", at: at("src/Card.tsx", "styles.card}", "card"), want: `${css}:${lineOf(css, ".card {")}` },
    { id: "def styles.cardHeader", method: "definition", at: at("src/Card.tsx", "styles.cardHeader", "cardHeader"), want: `${css}:${lineOf(css, ".card-header")}` },
    { id: "def on the import path", method: "definition", at: at("src/Card.tsx", '"./Card.module.css"', "Card.module"), want: `${css}:1` },
    { id: "def Card (TypeScript symbol)", method: "definition", at: at("src/App.tsx", "<Card title", "Card"), want: `src/Card.tsx:${lineOf("src/Card.tsx", "export function Card")}` },
    { id: "def styles.missing (no such class)", method: "definition", at: at("src/Card.tsx", "styles.missing", "missing"), want: null },
    { id: "hover styles.card", method: "hover", at: at("src/Card.tsx", "styles.card}", "card"), want: "padding" },
    { id: "hover Card (TypeScript symbol)", method: "hover", at: at("src/App.tsx", "<Card title", "Card"), want: "function Card" },
  ];
  const ts = mkCore([tsProvider()]);
  const extra = mkCore([genericProvider(CSS_MODULES)]);
  const rows = [];
  const totals: Record<string, { right: number; noise: number; hidden: number; chars: number; unlabelled: number }> = {};
  for (const c of cases) {
    const [a, b] = await Promise.all([ask(ts, `textDocument/${c.method}`, c.at), ask(extra, `textDocument/${c.method}`, c.at)]);
    const items = (x: Asked) => {
      if (c.method === "hover") {
        const t = hoverText(x.data?.result);
        return t === "" ? [] : [t];
      }
      return placesOf(x.data?.result, true).map(key);
    };
    const answers: Answer[] = [
      { server: "typescript", items: items(a) },
      { server: "cssmodules", items: items(b) },
    ];
    const given = [...new Set(answers.flatMap((x) => x.items).map((i) => (c.method === "hover" ? i : lineKey(i))))];
    // `i` is a hover text or a `file:line` key.
    const isWant = (i: string) => c.want !== null && (c.method === "hover" ? i.includes(c.want) : i === c.want);
    const out: Record<string, unknown> = {};
    for (const [name, fn] of Object.entries(combiners)) {
      const r = fn(answers);
      const shown = [...new Set(r.shown.map((i) => (c.method === "hover" ? i : lineKey(i))))];
      const score = {
        right: c.want === null ? shown.length === 0 : shown.some(isWant),
        noise: shown.filter((i) => !isWant(i)).length,
        hidden: given.filter((i) => !shown.includes(i)).length,
        chars: r.lines.join("\n").length,
        labelled: r.lines.every((l) => l.startsWith("[")),
      };
      out[name] = { lines: r.lines, ...score };
      const t = (totals[name] ??= { right: 0, noise: 0, hidden: 0, chars: 0, unlabelled: 0 });
      t.right += score.right ? 1 : 0;
      t.noise += score.noise;
      t.hidden += score.hidden;
      t.chars += score.chars;
      t.unlabelled += score.labelled || r.lines.length === 0 ? 0 : 1;
    }
    rows.push({ id: c.id, want: c.want, answers, combined: out });
    say(`  ${c.id}: typescript ${JSON.stringify(answers[0]?.items).slice(0, 90)} | cssmodules ${JSON.stringify(answers[1]?.items).slice(0, 90)}`);
  }
  await Promise.all([ts.dispose(), extra.dispose()]);
  for (const [name, t] of Object.entries(totals)) say(`  ${name.padEnd(30)} right ${t.right}/${cases.length}, noise ${t.noise}, hidden ${t.hidden}, ${t.chars} chars`);
  return { cases: rows, totals };
}

/** Cold cost: TypeScript alone against TypeScript plus the extra server, in parallel. */
async function cost() {
  say("== cost: typescript alone vs typescript + cssmodules (cold, parallel)");
  const p = at("src/Card.tsx", "styles.card}", "card");
  const alone: number[] = [];
  const both: number[] = [];
  const stopAlone: number[] = [];
  const stopBoth: number[] = [];
  let rss: { typescript: number | null; cssmodules: number | null } | undefined;
  for (let i = 0; i < RUNS; i++) {
    {
      const ts = mkCore([tsProvider()]);
      const a = await ask(ts, "textDocument/definition", p);
      alone.push(a.ms);
      const t0 = performance.now();
      await ts.dispose();
      stopAlone.push(Math.round(performance.now() - t0));
    }
    {
      const ts = mkCore([tsProvider()]);
      const extra = mkCore([genericProvider(CSS_MODULES)]);
      const t0 = performance.now();
      const [a, b] = await Promise.all([ask(ts, "textDocument/definition", p), ask(extra, "textDocument/definition", p)]);
      both.push(Math.round(performance.now() - t0));
      rss ??= { typescript: await rssOf(a.data?.pid), cssmodules: await rssOf(b.data?.pid) };
      const t1 = performance.now();
      await Promise.all([ts.dispose(), extra.dispose()]);
      stopBoth.push(Math.round(performance.now() - t1));
    }
  }
  const out = {
    aloneMs: { runs: alone, median: median(alone) },
    bothMs: { runs: both, median: median(both) },
    stopAloneMs: median(stopAlone),
    stopBothMs: median(stopBoth),
    rssMb: rss,
  };
  say(`  alone ${out.aloneMs.median} ms, both ${out.bothMs.median} ms; stop ${out.stopAloneMs} / ${out.stopBothMs} ms; RSS ${JSON.stringify(rss)}`);
  return out;
}

/** Two long-lived servers on one file: a disk edit between two calls must reach both. */
async function sync() {
  say("== sync: a disk edit between two calls (long-lived cores)");
  const ts = mkCore([tsProvider()], { oneShot: false });
  const extra = mkCore([genericProvider(CSS_MODULES)], { oneShot: false });
  const p = at("src/Card.tsx", "styles.card}", "card");
  const both = async (q: Place) => {
    const [a, b] = await Promise.all([ask(ts, "textDocument/definition", q), ask(extra, "textDocument/definition", q)]);
    return { typescript: placesOf(a.data?.result).map(key), cssmodules: placesOf(b.data?.result).map(key) };
  };
  const before = await both(p);
  const tsx = join(PROJ, "src/Card.tsx");
  const css = join(PROJ, "src/Card.module.css");
  try {
    writeFileSync(tsx, `// s19\n${FILES["src/Card.tsx"]}`);
    writeFileSync(css, `/* s19 */\n${FILES["src/Card.module.css"]}`);
    const after = await both({ ...p, line: p.line + 1 });
    const cssLine = lineOf("src/Card.module.css", ".card {");
    const out = {
      before,
      afterOneLineAddedToBothFiles: after,
      cssmodulesFollowsBothEdits: after.cssmodules.some((k) => k.startsWith(`src/Card.module.css:${cssLine + 1}:`)),
      typescriptStillAnswers: after.typescript.length > 0 && JSON.stringify(after.typescript) === JSON.stringify(before.typescript),
    };
    say(`  before ${JSON.stringify(before)}\n  after  ${JSON.stringify(after)}`);
    return out;
  } finally {
    writeFileSync(tsx, FILES["src/Card.tsx"] as string);
    writeFileSync(css, FILES["src/Card.module.css"] as string);
    await Promise.all([ts.dispose(), extra.dispose()]);
  }
}

/** A missing, crashing, hanging or slow extra server next to TypeScript. */
async function bad() {
  say("== bad extra servers next to typescript");
  const p = at("src/Card.tsx", "styles.card}", "card");
  const rows = [];
  const once = async (mode: string, policy: string) => {
    const ts = mkCore([tsProvider()]);
    const extra = mkCore([genericProvider(fake(mode))]);
    const ac = new AbortController();
    const t0 = performance.now();
    const tsP = ask(ts, "textDocument/definition", p);
    const exP = ask(extra, "textDocument/definition", p, { signal: ac.signal });
    const a = await tsP;
    const tsMs = Math.round(performance.now() - t0);
    let b: Asked | "late";
    if (policy.startsWith("wait")) b = await exP;
    else {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<"late">((r) => {
        timer = setTimeout(() => r("late"), Math.max(0, EXTRA_DEADLINE_MS - (performance.now() - t0)));
      });
      b = await Promise.race([exP, late]);
      clearTimeout(timer);
      if (b === "late") ac.abort();
    }
    const answerMs = Math.round(performance.now() - t0);
    const t1 = performance.now();
    await Promise.all([ts.dispose(), extra.dispose()]);
    return {
      typescriptMs: tsMs,
      typescriptAnswered: placesOf(a.data?.result).length > 0,
      answerMs,
      extra: b === "late" ? `no answer in ${EXTRA_DEADLINE_MS} ms` : (b.failed?.split("\n")[0] ?? b.data?.error ?? "answered"),
      stopMs: Math.round(performance.now() - t1),
    };
  };
  // S19_FAST=1 leaves out the two cells that wait for today's long timeouts.
  const fast = process.env.S19_FAST === "1";
  for (const mode of ["ok", "missing", "exit", "delay:300", "delay:3000", "no-init", "no-answer"]) {
    for (const policy of ["wait for every server (today's timeouts)", `deadline ${EXTRA_DEADLINE_MS} ms for the extra server`]) {
      // The long timeouts are measured once; every other cell three times.
      const long = policy.startsWith("wait") && (mode === "no-init" || mode === "no-answer");
      if (long && fast) continue;
      const runs = [];
      for (let i = 0; i < (long ? 1 : 3); i++) runs.push(await once(mode, policy));
      const row = {
        mode,
        policy,
        typescriptAnswered: runs.every((r) => r.typescriptAnswered),
        typescriptMs: runs.map((r) => r.typescriptMs),
        answerMs: runs.map((r) => r.answerMs),
        stopMs: runs.map((r) => r.stopMs),
        extra: (runs[0] as (typeof runs)[number]).extra,
      };
      rows.push(row);
      say(`  ${mode.padEnd(11)} ${policy.slice(0, 8).padEnd(9)} ts ${row.typescriptMs.join("/")} ms, answer ${row.answerMs.join("/")} ms, stop ${row.stopMs.join("/")} ms  extra: ${row.extra}`);
    }
  }
  return { deadlineMs: EXTRA_DEADLINE_MS, rows };
}

/** What groot 0.7 prints today in the scratch project (the shell command, TypeScript only). */
function today() {
  say("== today: groot in the shell on the scratch project");
  const card = at("src/Card.tsx", "styles.card}", "card");
  const groot = join(REPO, "dist", "groot.js");
  const out: Record<string, unknown> = {};
  for (const cmd of [
    `def card src/Card.tsx:${card.line}`,
    `hover card src/Card.tsx:${card.line}`,
    "def styles.card",
    `refs card src/Card.module.css:${lineOf("src/Card.module.css", ".card {")}`,
    "outline src/Card.module.css",
    "check src/Card.tsx",
    "status",
  ]) {
    const t0 = performance.now();
    const r = spawnSync("node", [groot, ...cmd.split(" ")], { cwd: PROJ, encoding: "utf8" });
    out[`groot ${cmd}`] = { exit: r.status, ms: Math.round(performance.now() - t0), stdout: redact(r.stdout.trim()), stderr: redact(r.stderr.trim()) };
    say(`  groot ${cmd} -> exit ${r.status}: ${redact((r.stdout || r.stderr).trim()).split("\n").slice(0, 3).join(" | ")}`);
  }
  return out;
}

/** `Engine.locate` of a generic server: what `groot status` could list. */
async function located() {
  const ctx = { root: PROJ, runtime, logger };
  const out: Record<string, unknown> = {};
  for (const d of [CSS_MODULES, CSS_VARIABLES, { ...CSS_MODULES, name: "tailwind", command: "tailwindcss-language-server" }]) {
    const engine = (await genericProvider(d).engines(ctx))[0] as Engine;
    out[d.name] = redactDeep(await engine.locate?.(ctx));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------

const results: Record<string, unknown> = existsSync(RESULT) ? JSON.parse(readFileSync(RESULT, "utf8")) : {};
const want = (phase: string) => PHASE === "all" || PHASE === phase;
results.meta = {
  date: new Date().toISOString().slice(0, 10),
  platform: `${process.platform}-${process.arch}`,
  runtime: `${runtime.name} ${runtime.version}`,
  runs: "5 per measure by default (the run lists show the real count); the committed cost phase was run with 10",
  servers: { "cssmodules-language-server": "1.5.2", "css-variables-language-server": "2.8.4", typescript: "tsgo, groot's bundled TypeScript 7" },
  project: "TSX + CSS Module + tokens CSS, built by the script (see FILES)",
};
if (want("today")) results.today = today();
if (want("q1")) {
  results.q1 = redactDeep(await probeServer(CSS_MODULES, cssModulesProbes()));
  results.status = await located();
}
if (want("combine")) results.combine = redactDeep(await combine());
if (want("cost")) results.cost = await cost();
if (want("sync")) results.sync = await sync();
if (want("bad")) results.bad = redactDeep(await bad());
if (want("q4")) {
  // First the plain declaration (a null configuration answer), then with the server's defaults.
  const plain = mkCore([genericProvider({ ...CSS_VARIABLES, configuration: undefined })]);
  const p = cssVariablesProbes()[0] as Probe;
  // The server asks for its configuration after the start and dies on the null answer: the
  // first call may still get through, so ask three times.
  const tries: string[] = [];
  for (let i = 0; i < 3; i++) {
    const a = await ask(plain, p.method, p.at);
    tries.push(a.failed?.split("\n")[0] ?? a.data?.error ?? verdict(p, a));
    await sleep(300);
  }
  await plain.dispose();
  results.q4 = redactDeep({
    withNullConfiguration: { threeCalls: tries, stderr: logLines.filter((l) => l.includes("css-variables")).slice(0, 3) },
    ...(await probeServer(CSS_VARIABLES, cssVariablesProbes())),
  });
  say(`  with a null configuration answer, three calls: ${tries.join(" | ")}`);
}
results.log = [...new Set(logLines.map(redact))].slice(0, 40);
writeFileSync(RESULT, `${JSON.stringify(results, null, 1)}\n`);
say(`wrote ${relative(REPO, RESULT)}`);
process.exit(0);
