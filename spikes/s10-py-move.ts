// S10 (py-move-check): why basedpyright answers a move to another folder with wrong edits.
// Throwaway. Usage: bun spikes/s10-py-move.ts
// Fixtures in spikes/.cache/s10 (gitignored). For each layout and request variant: send
// workspace/willRenameFiles, record the edit, apply it in the fixture copy with the old file moved,
// and run basedpyright on the copy to count import errors. Writes spikes/results/s10-py-move.json.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CAPABILITIES, LspClient, type Json } from "./lib/lsp.ts";

const SPIKES = import.meta.dirname;
const WORK = join(SPIKES, ".cache/s10");
const BIN = join(SPIKES, "../node_modules/.bin");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const BODY: Record<string, string> = {
  "util/mathx.py": `def add(a: int, b: int) -> int:\n    return a + b\n`,
  "app.py": `from pkg.util.mathx import add\nfrom pkg.util import mathx\nimport pkg.util.mathx\n\nTHREE = add(1, 2) + mathx.add(0, 0) + pkg.util.mathx.add(0, 0)\n`,
  "deep/x.py": `from ..util.mathx import add\n\nFOUR = add(2, 2)\n`,
  "util/near.py": `from .mathx import add\n\nFIVE = add(2, 3)\n`,
};
const LAYOUTS = {
  flat: { base: "pkg", init: true, extra: { "pyproject.toml": `[project]\nname = "s10"\nversion = "0"\n` } },
  src: { base: "src/pkg", init: true, extra: { "pyproject.toml": `[project]\nname = "s10"\nversion = "0"\n` } },
  namespace: { base: "pkg", init: false, extra: { "pyproject.toml": `[project]\nname = "s10"\nversion = "0"\n` } },
} as const;
type Layout = keyof typeof LAYOUTS;

function fixture(layout: Layout): string {
  const root = join(WORK, layout);
  rmSync(root, { recursive: true, force: true });
  const { base, init, extra } = LAYOUTS[layout];
  const files: Record<string, string> = { ...extra };
  for (const [rel, text] of Object.entries(BODY)) files[`${base}/${rel}`] = text;
  files[`${base}/lib/.keep`] = "";
  if (init) for (const d of ["", "util", "deep", "lib"]) files[`${base}/${d ? `${d}/` : ""}__init__.py`] = "";
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  return root;
}

const uri = (p: string) => pathToFileURL(p).href;
const edits = (e: Json): Json[] => (e?.documentChanges ?? []).flatMap((dc: Json) => dc.edits.map((x: Json) => ({ uri: dc.textDocument.uri, ...x })));

function apply(root: string, e: Json) {
  const byFile = new Map<string, Json[]>();
  for (const x of edits(e)) byFile.set(x.uri, [...(byFile.get(x.uri) ?? []), x]);
  for (const [u, es] of byFile) {
    const path = fileURLToPath(u);
    const lines = readFileSync(path, "utf8").split("\n");
    for (const x of es.sort((a, b) => b.range.start.line - a.range.start.line || b.range.start.character - a.range.start.character)) {
      const l = lines[x.range.start.line]!;
      lines[x.range.start.line] = l.slice(0, x.range.start.character) + x.newText + l.slice(x.range.end.character);
    }
    writeFileSync(path, lines.join("\n"));
  }
}

function importErrors(root: string): number {
  try {
    execFileSync(join(BIN, "basedpyright"), ["--outputjson", "."], { cwd: root, stdio: "pipe" });
    return 0;
  } catch (err: Json) {
    const j = JSON.parse(String(err.stdout));
    return j.generalDiagnostics.filter((d: Json) => /reportMissingImports|reportAttributeAccessIssue|reportMissingModuleSource/.test(d.rule ?? "")).length;
  }
}

type Variant = "baseline" | "announce-target-dir" | "target-on-disk";
async function one(layout: Layout, variant: Variant, kind: "move" | "rename"): Promise<Json> {
  const root = fixture(layout);
  const base = join(root, LAYOUTS[layout].base);
  const from = join(base, "util/mathx.py");
  const to = kind === "move" ? join(base, "lib/summ.py") : join(base, "util/summ.py");
  CAPABILITIES.workspace = { ...CAPABILITIES.workspace, workspaceEdit: { documentChanges: true }, fileOperations: { willRename: true } };
  const c = new LspClient({ cmd: join(BIN, "basedpyright-langserver"), args: ["--stdio"], cwd: root, rootDir: root, configuration: { python: { analysis: { diagnosticMode: "workspace", typeCheckingMode: "standard", autoSearchPaths: true } } } });
  try {
    await c.initialize();
    for (const rel of Object.keys(BODY)) {
      const p = join(base, rel);
      c.notify("textDocument/didOpen", { textDocument: { uri: uri(p), languageId: "python", version: 1, text: readFileSync(p, "utf8") } });
    }
    await sleep(5_000);
    if (variant === "announce-target-dir") c.notify("workspace/didChangeWatchedFiles", { changes: [{ uri: uri(dirname(to)), type: 1 }] });
    if (variant === "target-on-disk") writeFileSync(to, "");
    const r = await c.request("workspace/willRenameFiles", { files: [{ oldUri: uri(from), newUri: uri(to) }] });
    const all = edits(r.result);
    if (variant === "target-on-disk") rmSync(to);
    apply(root, r.result);
    renameSync(from, to);
    const text = all.map((x) => `${fileURLToPath(x.uri).replace(root, "")}:${x.range.start.line + 1} -> ${x.newText}`);
    return { layout, variant, kind, edits: text, importErrorsAfter: importErrors(root) };
  } finally {
    await c.shutdown();
  }
}

const results: Json[] = [];
for (const layout of Object.keys(LAYOUTS) as Layout[]) {
  for (const [variant, kind] of [["baseline", "rename"], ["baseline", "move"], ["announce-target-dir", "move"], ["target-on-disk", "move"]] as const) {
    const r = await one(layout, variant, kind).catch((e) => ({ layout, variant, kind, error: String(e).replaceAll(WORK, "<work>") }));
    console.error(JSON.stringify(r));
    results.push(r);
  }
}
const ver = execFileSync(join(BIN, "basedpyright"), ["--version"]).toString().split("\n")[0];
writeFileSync(join(SPIKES, "results/s10-py-move.json"), `${JSON.stringify({ server: ver, results }, null, 2)}\n`);
