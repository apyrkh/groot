// S11, real repo part: the import fixes ts-ls and tsgo offer after a code move in vuejs/core.
// Throwaway. Usage: bun spikes/s11-code-actions-vue.ts <vue clone at SHA below> <ts-ls|tsgo|all>
// The clone needs no install (the servers read only its sources). The script resets the two
// files, then makes the A/B starting state: the prop validation helpers of
// `componentProps.ts` move to a new file `componentPropsValidation.ts` with no imports.
// It records, per missing name, the import candidates of the quickfix, the server's fix-all
// pick, and the unused-import edits of the old file. Writes spikes/results/s11-code-actions-vue.json.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CAPABILITIES, type Json, LspClient } from "./lib/lsp.ts";

export const VUE_SHA = "ce70d74e973e9a0e48af3d828955d592a0dfb979";
const SPIKES = import.meta.dirname;
const REPO = join(SPIKES, "..");
const BIN = join(REPO, "node_modules/.bin");
const VUE = process.argv[2] ?? "";
const WHICH = process.argv[3] ?? "all";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const SRC = "packages/runtime-core/src";
const OLD = `${SRC}/componentProps.ts`;
const NEW = `${SRC}/componentPropsValidation.ts`;

/** The starting state: lines from `function getType` to the end move to NEW, exported. */
function makeStartState(): void {
  execFileSync("git", ["-C", VUE, "checkout", "--", OLD]);
  execFileSync("rm", ["-f", join(VUE, NEW)]);
  const text = readFileSync(join(VUE, OLD), "utf8");
  const at = text.indexOf("function getType(");
  const cut = text.lastIndexOf("\n\n", at) + 2;
  const moved = text
    .slice(cut)
    .replace(/^function validateProps\(/m, "export function validateProps(");
  writeFileSync(join(VUE, OLD), text.slice(0, cut));
  writeFileSync(join(VUE, NEW), moved);
}

function launch(srv: "ts-ls" | "tsgo"): LspClient {
  CAPABILITIES.textDocument = {
    ...CAPABILITIES.textDocument,
    codeAction: {
      dataSupport: true,
      resolveSupport: { properties: ["edit"] },
      codeActionLiteralSupport: { codeActionKind: { valueSet: ["", "quickfix", "source"] } },
    },
  };
  return srv === "ts-ls"
    ? new LspClient({
        cmd: join(BIN, "typescript-language-server"),
        args: ["--stdio"],
        cwd: VUE,
        rootDir: VUE,
        initializationOptions: {
          tsserver: { path: join(REPO, "node_modules/typescript-6/lib/tsserver.js") },
        },
      })
    : new LspClient({
        cmd: join(REPO, "node_modules/@typescript/typescript-darwin-arm64/lib/tsc"),
        args: ["--lsp", "--stdio"],
        cwd: VUE,
        rootDir: VUE,
        pullDiagnostics: true,
      });
}

function editLines(edit: Json): string[] {
  const out: string[] = [];
  const one = (u: string, es: Json[]) =>
    out.push(`${relative(VUE, fileURLToPath(u))}: ${es.map((e) => JSON.stringify(e.newText)).join(" | ")}`);
  for (const [u, es] of Object.entries(edit?.changes ?? {})) one(u, es as Json[]);
  for (const dc of edit?.documentChanges ?? []) if (dc.textDocument) one(dc.textDocument.uri, dc.edits);
  return out;
}

async function run(srv: "ts-ls" | "tsgo"): Promise<Json> {
  makeStartState();
  const c = launch(srv);
  const pushed = new Map<string, Json[]>();
  c.onNotification((m) => {
    if (m.method === "textDocument/publishDiagnostics")
      pushed.set(fileURLToPath(m.params.uri), m.params.diagnostics);
  });
  const res: Json = { server: srv, vue: VUE_SHA };
  try {
    const t0 = performance.now();
    await c.initialize();
    for (const rel of [NEW, OLD]) {
      c.notify("textDocument/didOpen", {
        textDocument: { uri: pathToFileURL(join(VUE, rel)).href, languageId: "typescript", version: 1, text: readFileSync(join(VUE, rel), "utf8") },
      });
    }
    // Wait for diagnostics of both files (push on ts-ls, pull on tsgo).
    const diagsOf = async (rel: string): Promise<Json[]> => {
      for (let i = 0; i < 120; i++) {
        const p = pushed.get(join(VUE, rel));
        if (p && p.length > 0) return p;
        if (srv === "tsgo") {
          const r = await c.request("textDocument/diagnostic", { textDocument: { uri: pathToFileURL(join(VUE, rel)).href } });
          if ((r.result?.items ?? []).length > 0) return r.result.items;
        }
        await sleep(500);
      }
      return [];
    };
    for (const rel of [NEW, OLD]) {
      const uri = pathToFileURL(join(VUE, rel)).href;
      const ds = await diagsOf(rel);
      const file: Json = { readyMs: Math.round(performance.now() - t0), diagnostics: ds.length };
      const names: Json = {};
      for (const d of ds) {
        const name = /Cannot find name '([^']+)'/.exec(d.message)?.[1];
        if (!name) continue;
        const r = await c.request("textDocument/codeAction", { textDocument: { uri }, range: d.range, context: { diagnostics: [d], only: ["quickfix"] } });
        const imports = (r.result ?? [])
          .map((a: Json) => a.title as string)
          .filter((t: string) => /^(Add|Update) import from|^Add .* to existing import/.test(t));
        names[name] = { line: d.range.start.line + 1, imports };
      }
      file.missing = names;
      const whole = { start: { line: 0, character: 0 }, end: { line: 100000, character: 0 } };
      for (const kind of ["source.addMissingImports.ts", "source.fixAll", "source.removeUnusedImports", "source.removeUnusedImports.ts", "source.organizeImports"]) {
        const t = performance.now();
        const r = await c.request("textDocument/codeAction", { textDocument: { uri }, range: whole, context: { diagnostics: ds, only: [kind] } });
        const acts = [];
        for (const a of r.result ?? []) {
          let edit = a.edit;
          if (!edit && a.data !== undefined) edit = (await c.request("codeAction/resolve", a)).result?.edit;
          acts.push({ title: a.title, kind: a.kind, edit: editLines(edit) });
        }
        file[kind] = { ms: Math.round(performance.now() - t), actions: acts };
      }
      res[rel] = file;
    }
    const ws = await c.request("workspace/symbol", { query: "warn" });
    res.workspaceSymbolWarn = (ws.result ?? [])
      .filter((s: Json) => s.name === "warn")
      .map((s: Json) => `${relative(VUE, fileURLToPath(s.location.uri))} kind=${s.kind} container=${s.containerName ?? ""}`);
  } finally {
    await c.shutdown();
    execFileSync("git", ["-C", VUE, "checkout", "--", OLD]);
    execFileSync("rm", ["-f", join(VUE, NEW)]);
  }
  return res;
}

if (!VUE) throw new Error("usage: bun spikes/s11-code-actions-vue.ts <vue clone> <ts-ls|tsgo|all>");
const results: Json[] = [];
for (const s of WHICH === "all" ? (["ts-ls", "tsgo"] as const) : [WHICH as "ts-ls" | "tsgo"]) {
  const r = await run(s).catch((e) => ({ server: s, error: String(e) }));
  console.error(JSON.stringify(r, null, 2));
  results.push(r);
}
const out = join(SPIKES, "results/s11-code-actions-vue.json");
writeFileSync(out, `${JSON.stringify(results, null, 2).replaceAll(REPO, "<repo>").replaceAll(VUE, "<vue>")}\n`);
