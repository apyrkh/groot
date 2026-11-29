import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { LspClient, type Json } from "./lsp.ts";
import type { Loc } from "./groundtruth.ts";

export const SPIKES = join(import.meta.dirname, "..");
export const BIN = join(SPIKES, "node_modules", ".bin");
export type EngineId = "ts-ls" | "vtsls";
export const ENGINES: EngineId[] = ["ts-ls", "vtsls"];

export function makeClient(engine: EngineId, root: string, opts: { tsserverPath?: string } = {}) {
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
