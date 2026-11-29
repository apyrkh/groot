import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { LspClient, type Json } from "./lsp.ts";
import type { Loc, SymbolTruth } from "./groundtruth.ts";

export const SPIKES = join(import.meta.dirname, "..");
export const BIN = join(SPIKES, "node_modules", ".bin");
export type EngineId = "ts-ls" | "vtsls" | "tsgo";
export const ENGINES: EngineId[] = ["ts-ls", "vtsls"];
export const S4_ENGINES: EngineId[] = ["ts-ls", "tsgo"];

export function makeClient(engine: EngineId, root: string, opts: { tsserverPath?: string; pullDiagnostics?: boolean } = {}) {
  if (engine === "tsgo") {
    // The real bin a TS 7 workspace has. On Node >= 22.15 it execve()s into the native binary.
    return new LspClient({
      cmd: "node",
      args: [join(SPIKES, "node_modules", "typescript7", "bin", "tsc"), "--lsp", "--stdio"],
      cwd: root,
      rootDir: root,
      pullDiagnostics: opts.pullDiagnostics,
    });
  }
  if (engine === "ts-ls") {
    return new LspClient({
      cmd: join(BIN, "typescript-language-server"),
      args: ["--stdio"],
      cwd: root,
      rootDir: root,
      initializationOptions: {
        hostInfo: "groot-mcp",
        ...(opts.tsserverPath ? { tsserver: { path: opts.tsserverPath } } : {}),
      },
    });
  }
  const globalTsdk = opts.tsserverPath?.replace(/\/tsserver\.js$/, "");
  return new LspClient({
    cmd: join(BIN, "vtsls"),
    args: ["--stdio"],
    cwd: root,
    rootDir: root,
    configuration: {
      vtsls: {
        autoUseWorkspaceTsdk: !opts.tsserverPath,
        ...(globalTsdk ? { typescript: { globalTsdk } } : {}),
      },
      typescript: globalTsdk ? { tsdk: globalTsdk } : {},
      javascript: {},
    },
  });
}

export const uriOf = (root: string, rel: string) => pathToFileURL(join(root, rel)).href;
export const textOf = (root: string, rel: string) => readFileSync(join(root, rel), "utf8");

/** Normalize LSP Location / LocationLink results to "relpath:line:col" keys. */
export function locKeys(root: string, res: Json): string[] {
  const arr: Json[] = !res ? [] : Array.isArray(res) ? res : [res];
  return arr
    .map((l) => {
      const uri = l.uri ?? l.targetUri;
      const r = l.range ?? l.targetSelectionRange;
      return `${relative(root, fileURLToPath(uri))}:${r.start.line}:${r.start.character}`;
    })
    .sort();
}

export function editKeys(root: string, edit: Json): string[] {
  const keys: string[] = [];
  const add = (uri: string, edits: Json[]) => {
    for (const e of edits) keys.push(`${relative(root, fileURLToPath(uri))}:${e.range.start.line}:${e.range.start.character}`);
  };
  if (edit?.changes) for (const [u, es] of Object.entries(edit.changes)) add(u, es as Json[]);
  for (const dc of edit?.documentChanges ?? []) if (dc.edits) add(dc.textDocument.uri, dc.edits);
  return keys.sort();
}

export const sameFileLine = (keys: string[], loc: Loc) =>
  keys.some((k) => k.startsWith(`${loc.file}:${loc.line}:`));

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function diff(actual: string[], truth: string[]) {
  const a = new Set(actual);
  const t = new Set(truth);
  return { missing: truth.filter((k) => !a.has(k)), extra: actual.filter((k) => !t.has(k)) };
}

const REPO_ROOT = `${dirname(SPIKES)}/`;
/** Redact local paths: checkout -> <repo>/, home -> ~. Results are committed to a public repo. */
export function redact(text: string): string {
  return text.replaceAll(REPO_ROOT, "<repo>/").replaceAll(homedir(), "~");
}
export function saveResult(name: string, obj: unknown) {
  writeFileSync(join(SPIKES, "results", name), `${redact(JSON.stringify(obj, null, 1))}\n`);
}

export async function stableRefs(c: LspClient, root: string, uri: string, s: SymbolTruth) {
  let prev = -1;
  let keys: string[] = [];
  for (let i = 0; i < 40; i++) {
    keys = locKeys(root, (await c.refs(uri, s.decl.line, s.decl.col)).result);
    if (keys.length > 0 && keys.length === prev) return { keys, polls: i + 1 };
    prev = keys.length;
    await sleep(300);
  }
  return { keys, polls: 40 };
}

/** One file per referencing project: package dir + (test|build). */
export function dependents(root: string, name: string): string[] {
  const files = execFileSync("rg", ["-l", "-w", "--glob", "*.ts", "--glob", "!node_modules", "--glob", "!dist", name], { cwd: root, encoding: "utf8" }).trim().split("\n");
  const groups = new Map<string, string>();
  for (const f of files) {
    const pkg = f.startsWith("packages/") ? f.split("/").slice(0, 2).join("/") : "(root)";
    const kind = /\.test\.|\/tests?\//.test(f) ? "spec" : "build";
    if (!groups.has(`${pkg}:${kind}`)) groups.set(`${pkg}:${kind}`, f);
  }
  return [...groups.values()].slice(0, 12);
}
