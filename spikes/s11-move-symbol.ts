// S11 (move-symbol-spike): can ts-ls and tsgo move a symbol to another file and fix every import, through LSP?
// Throwaway. Usage: bun spikes/s11-move-symbol.ts [engine,engine] [repo,repo] [case,case]
// Works on fresh APFS copies (cp -c) of pinned clones. Never writes into the clones. The project's own tsc is the judge.
// Clone dirs: spikes/.cache/<id>, or S11_DIR_<ID> (for example S11_DIR_HONO). Prepared copies: spikes/.cache/s11-base/<id>.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { dependents, makeClient, saveResult, sleep, textOf, uriOf, type EngineId } from "./lib/engines.ts";
import { CAPABILITIES, type Json, type LspClient } from "./lib/lsp.ts";
import { CACHE } from "./repos.ts";

const BASE = join(CACHE, "s11-base");
const RUNS = join(CACHE, "s11-runs");

interface Case {
  repo: "hono" | "tse";
  id: string;
  what: string;
  file: string; // declaration file
  name: string;
  checks: string[][]; // tsc argument lists, run in the copy root
}
const honoChecks = [["-p", "tsconfig.build.json", "--noEmit"], ["-p", "tsconfig.spec.json", "--noEmit"]];
const tseTU = [["-b", "packages/type-utils/tsconfig.build.json", "packages/type-utils/tsconfig.spec.json", "packages/eslint-plugin/tsconfig.build.json"]];
const tseRS = [["-b", "packages/rule-schema-to-typescript-types/tsconfig.build.json", "packages/rule-schema-to-typescript-types/tsconfig.spec.json"]];
const CASES: Case[] = [
  { repo: "hono", id: "1-function", what: "exported function, relative imports", file: "src/utils/encode.ts", name: "encodeBase64Url", checks: honoChecks },
  { repo: "hono", id: "2-class", what: "exported class", file: "src/http-exception.ts", name: "HTTPException", checks: honoChecks },
  { repo: "hono", id: "3-barrel", what: "symbol re-exported by a barrel (no path alias in hono)", file: "src/utils/html.ts", name: "raw", checks: honoChecks },
  { repo: "hono", id: "4-local-deps", what: "function with local helpers, consts and types in the old file", file: "src/utils/body.ts", name: "parseBody", checks: honoChecks },
  { repo: "tse", id: "1-function", what: "exported function, relative imports", file: "packages/type-utils/src/predicates.ts", name: "isTypeNeverType", checks: tseTU },
  { repo: "tse", id: "2-class", what: "exported class", file: "packages/rule-schema-to-typescript-types/src/errors.ts", name: "NotSupportedError", checks: tseRS },
  { repo: "tse", id: "3-barrel-alias", what: "barrel export used through the package-name alias", file: "packages/type-utils/src/predicates.ts", name: "isTypeAnyType", checks: tseTU },
  { repo: "tse", id: "4-local-deps", what: "function with a local const and imports in the old file", file: "packages/type-utils/src/predicates.ts", name: "isNullableType", checks: tseTU },
];

const sh = (cmd: string, args: string[], cwd?: string) => spawnSync(cmd, args, { cwd, encoding: "utf8", maxBuffer: 1 << 28 });
const cloneDir = (id: string) => process.env[`S11_DIR_${id.toUpperCase()}`] ?? join(CACHE, id);

/** Errors as "TSxxxx message" lines (paths and positions dropped, so a moved line is the same error). */
function tscErrors(root: string, checks: string[][]): string[] {
  const out: string[] = [];
  for (const args of checks) {
    const r = sh(join(root, "node_modules/.bin/tsc"), ["--pretty", "false", ...args], root);
    for (const line of (r.stdout + r.stderr).split("\n")) {
      const m = /^(.*?)\(\d+,\d+\): error (TS\d+): (.*)$/.exec(line);
      if (m) { out.push(`${m[2]} ${m[3]}`); (ERR_FILES[`${m[2]} ${m[3]}`] ??= new Set()).add(m[1]!.replace(/^.*\/(?=src\/|packages\/)/, "")); }
      else if (/error TS/.test(line)) out.push(line.replace(/^.*error /, ""));
    }
  }
  return out.sort();
}

function prepare(repo: string): string {
  const dir = join(BASE, repo);
  if (existsSync(dir)) return dir;
  mkdirSync(BASE, { recursive: true });
  // Copy to a temp name first, so a killed run never leaves a half copy that looks prepared.
  const tmp = `${dir}.partial`;
  rmSync(tmp, { recursive: true, force: true });
  const r = sh("cp", ["-cR", cloneDir(repo), tmp]);
  if (r.status !== 0) throw new Error(`copy failed: ${r.stderr.slice(0, 300)}`);
  sh("mv", [tmp, dir]);
  // Build once so project references of tse have their declaration output (the project's own build).
  if (repo === "tse") tscErrors(dir, [["-b", ...tseTU[0]!.slice(1), ...tseRS[0]!.slice(1)]]);
  return dir;
}

type Edit = { range: { start: { line: number; character: number }; end: { line: number; character: number } }; newText: string };
function applyText(text: string, edits: Edit[]): string {
  const lines = text.split("\n");
  const offs: number[] = [];
  let o = 0;
  for (const l of lines) { offs.push(o); o += l.length + 1; }
  const at = (p: { line: number; character: number }) => (offs[p.line] ?? text.length) + p.character;
  for (const e of [...edits].sort((a, b) => at(b.range.start) - at(a.range.start))) text = text.slice(0, at(e.range.start)) + e.newText + text.slice(at(e.range.end));
  return text;
}
/** Write a WorkspaceEdit (changes or documentChanges with create/rename/delete) to disk. Returns its shape. */
function writeEdit(root: string, edit: Json) {
  const shape = { files: 0, textEdits: 0, creates: 0, renames: 0, deletes: 0 };
  const touch = (uri: string, edits: Edit[]) => {
    const p = fileURLToPath(uri);
    const old = existsSync(p) ? readFileSync(p, "utf8") : "";
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, applyText(old, edits));
    shape.files++;
    shape.textEdits += edits.length;
  };
  for (const [u, es] of Object.entries(edit?.changes ?? {})) touch(u, es as Edit[]);
  for (const dc of edit?.documentChanges ?? []) {
    if (dc.kind === "create") { const p = fileURLToPath(dc.uri); mkdirSync(dirname(p), { recursive: true }); if (!existsSync(p)) writeFileSync(p, ""); shape.creates++; }
    else if (dc.kind === "rename") { rmSync(fileURLToPath(dc.newUri), { force: true }); sh("mv", [fileURLToPath(dc.oldUri), fileURLToPath(dc.newUri)]); shape.renames++; }
    else if (dc.kind === "delete") { rmSync(fileURLToPath(dc.uri), { force: true }); shape.deletes++; }
    else touch(dc.textDocument.uri, dc.edits);
  }
  return shape;
}

function declRange(root: string, c: Case) {
  const lines = textOf(root, c.file).split("\n");
  const re = new RegExp(`^export (?:abstract )?(?:const|function|class|async function) (${c.name})\\b`);
  for (let i = 0; i < lines.length; i++) {
    const m = re.exec(lines[i]!);
    if (m) { const col = lines[i]!.indexOf(c.name, 7); return { start: { line: i, character: col }, end: { line: i, character: col + c.name.length } }; }
  }
  throw new Error(`declaration of ${c.name} not found in ${c.file}`);
}

function declarations(root: string, name: string): string[] {
  const r = sh("rg", ["-l", "--glob", "*.ts", "--glob", "!node_modules", "--glob", "!dist", "--glob", "!*.d.ts", `^\\s*(export )?(declare )?(abstract )?(async )?(const|function|class) ${name}\\b`], root);
  return r.stdout.trim().split("\n").filter(Boolean).sort();
}

async function runCase(engine: EngineId, c: Case) {
  const t0 = Date.now();
  const res: Json = { repo: c.repo, case: c.id, what: c.what, symbol: `${c.name} in ${c.file}`, engine };
  const base = prepare(c.repo);
  const baseline = (BASELINES[c.repo + c.checks.join()] ??= tscErrors(base, c.checks));
  res.baselineErrors = baseline.length;
  const root = join(RUNS, `${c.repo}-${c.id}-${engine}`);
  rmSync(root, { recursive: true, force: true });
  mkdirSync(RUNS, { recursive: true });
  const cp = sh("cp", ["-cR", base, root]);
  if (cp.status !== 0) throw new Error(`copy failed: ${cp.stderr.slice(0, 300)}`);
  let client: LspClient | undefined;
  try {
    const range = declRange(root, c);
    client = makeClient(engine, root);
    const sent: Json[] = [];
    client.onNotification((m) => { if (m.method === "workspace/applyEdit") sent.push(m.params); });
    await client.initialize();
    const provider = client.initializeResult?.capabilities?.codeActionProvider;
    res.codeActionKinds = provider?.codeActionKinds ?? (provider ? "all" : "none");
    res.executeCommands = client.initializeResult?.capabilities?.executeCommandProvider?.commands ?? [];
    const uri = uriOf(root, c.file);
    client.didOpen(uri, textOf(root, c.file));
    const opened = process.env.S11_OPEN_ALL ? sh("rg", ["-l", "-w", "--glob", "*.ts", "--glob", "!node_modules", "--glob", "!dist", c.name], root).stdout.trim().split("\n") : dependents(root, c.name);
    res.openedFiles = opened.length;
    for (const f of opened.filter((f) => f !== c.file)) client.didOpen(uriOf(root, f), textOf(root, f));
    // Wait until the project is loaded: the move action shows up (ts-ls), or give up after 30 s.
    let actions: Json[] = [];
    const ask = async (only?: string[]) => (await client!.request("textDocument/codeAction", { textDocument: { uri }, range, context: { diagnostics: [], only } })).result ?? [];
    for (let i = 0; i < 30 && !actions.length; i++) { await sleep(1000); actions = await ask(["refactor.move"]); }
    const all: Json[] = await ask();
    const moves = all.filter((a) => /^refactor\.move/.test(a.kind ?? "") || /^Move to/.test(a.title ?? ""));
    res.moveActionsSeen = moves.map((a) => ({ title: a.title, kind: a.kind, shape: a.edit ? "edit" : a.command ? `command ${a.command.command}` : "data (resolve)", disabled: a.disabled?.reason }));
    res.onlyMoveFilterCount = actions.length;
    const pick = moves.find((a) => a.kind === "refactor.move.newFile") ?? moves[0];
    if (!pick || pick.disabled) {
      res.pass = false; res.reason = pick?.disabled ? `move action disabled: ${pick.disabled.reason}` : "no move refactor offered";
      return res;
    }
    // Apply: direct edit, or resolve, or command that makes the server send workspace/applyEdit.
    let edit: Json[] = [];
    let a = pick;
    if (!a.edit && !a.command && a.data) { a = (await client.request("codeAction/resolve", a)).result ?? a; }
    if (a.edit) edit = [a.edit];
    else if (a.command) {
      const r = await client.request("workspace/executeCommand", { command: a.command.command, arguments: a.command.arguments });
      res.executeCommandReply = r.error ? { error: String(r.error.message).slice(0, 200) } : { result: r.result === null ? "null" : typeof r.result };
      await sleep(500);
      edit = sent.map((s) => s.edit);
    }
    res.requestShape = { method: "textDocument/codeAction", only: ["refactor.move"], range: "identifier range of the declaration name", then: pick.command ? { method: "workspace/executeCommand", command: pick.command.command, arguments: "copied from the action (file, 1-based start and end of the name, refactor, action)", edit: "server sends workspace/applyEdit" } : "apply action.edit" };
    if (!edit.length) { res.pass = false; res.reason = "action gave no edit"; return res; }
    const shapes = edit.map((e) => writeEdit(root, e));
    res.editShape = shapes;
    const after = tscErrors(root, c.checks);
    const bset = new Map<string, number>();
    for (const e of baseline) bset.set(e, (bset.get(e) ?? 0) + 1);
    const fresh: string[] = [];
    for (const e of after) { const n = bset.get(e) ?? 0; if (n > 0) bset.set(e, n - 1); else fresh.push(e); }
    res.newErrors = fresh.length;
    res.newErrorSamples = fresh.slice(0, 5);
    res.newErrorFiles = [...new Set(fresh.flatMap((e) => [...(ERR_FILES[e] ?? [])]))].sort();
    const oldHas = declarations(root, c.name);
    res.declaredIn = oldHas;
    const oldFileStillDeclares = oldHas.includes(c.file);
    const ok = fresh.length === 0 && !oldFileStillDeclares && oldHas.length === 1;
    res.pass = ok;
    if (!ok) res.reason = fresh.length ? `${fresh.length} new tsc error(s)` : oldFileStillDeclares ? "symbol still declared in the old file" : `symbol declared ${oldHas.length} times`;
    return res;
  } catch (e) {
    res.pass = false; res.reason = `error: ${String(e).slice(0, 200)}`;
    return res;
  } finally {
    await client?.shutdown();
    rmSync(root, { recursive: true, force: true });
    res.seconds = Math.round((Date.now() - t0) / 1000);
  }
}
const BASELINES: Record<string, string[]> = {};
const ERR_FILES: Record<string, Set<string>> = {};

CAPABILITIES.workspace = { ...CAPABILITIES.workspace, workspaceEdit: { documentChanges: true, resourceOperations: ["create", "rename", "delete"] } };
CAPABILITIES.textDocument.codeAction = {
  codeActionLiteralSupport: { codeActionKind: { valueSet: ["", "quickfix", "refactor", "refactor.extract", "refactor.inline", "refactor.move", "refactor.rewrite", "source"] } },
  resolveSupport: { properties: ["edit"] },
  dataSupport: true,
  disabledSupport: true,
};

const engines = (process.argv[2] ?? "ts-ls,tsgo").split(",") as EngineId[];
const repos = (process.argv[3] ?? "hono,tse").split(",");
const only = process.argv[4]?.split(",");
const results: Json[] = [];
for (const c of CASES) {
  if (!repos.includes(c.repo) || (only && !only.includes(c.id))) continue;
  for (const e of engines) {
    const r = await runCase(e, c);
    results.push(r);
    console.error(`${c.repo} ${c.id} ${e}: ${r.pass ? "PASS" : "FAIL"} ${r.reason ?? ""} (${r.seconds}s)`);
  }
}
const versions = { ts6: { hono: "6.0.3", tse: "6.0.2" }, tsls: JSON.parse(readFileSync(join(import.meta.dirname, "node_modules/typescript-language-server/package.json"), "utf8")).version, tsgo: JSON.parse(readFileSync(join(import.meta.dirname, "node_modules/typescript7/package.json"), "utf8")).version, platform: `${process.platform}-${process.arch}` };
saveResult(`s11-move-symbol${process.argv[2] || process.argv[3] || process.argv[4] ? ".partial" : ""}.json`, { versions, results });
void relative;
