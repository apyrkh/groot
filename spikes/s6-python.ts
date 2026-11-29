// S6: pyright vs basedpyright on the Python fixture. Throwaway spike. Run: bun spikes/s6-python.ts <bin-dir>
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { LspClient } from "./lib/lsp.ts";

const binDir = process.argv[2]!;
const root = join(import.meta.dirname, "../test/fixtures/python");
const uri = (rel: string) => pathToFileURL(join(root, rel)).href;
const text = (rel: string) => readFileSync(join(root, rel), "utf8");
const short = (v: unknown) => JSON.stringify(v)?.slice(0, 160);

async function run(bin: string) {
  const c = new LspClient({
    cmd: join(binDir, `${bin}-langserver`),
    args: ["--stdio"],
    cwd: root,
    rootDir: root,
    configuration: process.env.S6_WS ? { python: { analysis: { diagnosticMode: "workspace" } }, basedpyright: { analysis: { diagnosticMode: "workspace" } } } : { python: {}, basedpyright: {} },
  });
  if (process.env.S6_LOGCFG) c.onNotification((m) => { if (m.method === "workspace/configuration") console.error("cfg", m.params.items.map((i: any) => i.section)); });
  const t0 = performance.now();
  await c.initialize();
  const caps = c.initializeResult.capabilities;
  const have = Object.fromEntries(
    ["definitionProvider", "typeDefinitionProvider", "implementationProvider", "referencesProvider", "renameProvider", "hoverProvider", "documentSymbolProvider", "workspaceSymbolProvider", "callHierarchyProvider", "diagnosticProvider"].map((k) => [k, caps[k] ? (caps[k] === true ? true : "opts") : false]),
  );
  const open = (rel: string) => c.notify("textDocument/didOpen", { textDocument: { uri: uri(rel), languageId: "python", version: 1, text: text(rel) } });
  open("shop/cart.py");
  if (process.env.S6_OPEN_ALL) for (const f of ["shop/pricing.py", "shop/shapes.py"]) open(f);
  const pos = (rel: string, line: number, needle: string, nth = 0) => {
    const l = text(rel).split("\n")[line]!;
    let i = -1;
    for (let k = 0; k <= nth; k++) i = l.indexOf(needle, i + 1);
    return { line, character: i };
  };
  const at = (rel: string, line: number, needle: string, nth = 0) => ({ textDocument: { uri: uri(rel) }, position: pos(rel, line, needle, nth) });
  const out: Record<string, unknown> = { serverInfo: c.initializeResult.serverInfo, caps: have };
  const timed = async (name: string, f: () => Promise<any>) => {
    const t = performance.now();
    const r = await f();
    out[name] = { ms: Math.round(performance.now() - t), ...(r?.error ? { error: short(r.error) } : { res: short(r?.result) }) };
  };
  if (process.env.S6_WAIT) await new Promise((r) => setTimeout(r, Number(process.env.S6_WAIT)));
  await timed("definition(first)", () => c.request("textDocument/definition", at("shop/cart.py", 5, "apply_discount")));
  out.coldMsToFirstDefinition = Math.round(performance.now() - t0);
  await timed("definition", () => c.request("textDocument/definition", at("shop/cart.py", 5, "apply_discount")));
  await timed("typeDefinition", () => c.request("textDocument/typeDefinition", at("shop/cart.py", 9, "s.area")));
  open("shop/shapes.py");
  await timed("implementation(Shape.area)", () => c.request("textDocument/implementation", at("shop/shapes.py", 3, "area")));
  await timed("references", () => c.request("textDocument/references", { ...at("shop/pricing.py", 3, "apply_discount"), context: { includeDeclaration: false } }));
  await timed("prepareRename", () => c.request("textDocument/prepareRename", at("shop/pricing.py", 3, "apply_discount")));
  await timed("rename", () => c.request("textDocument/rename", { ...at("shop/pricing.py", 3, "apply_discount"), newName: "discounted" }));
  await timed("hover", () => c.request("textDocument/hover", at("shop/cart.py", 5, "apply_discount")));
  await timed("documentSymbol", () => c.request("textDocument/documentSymbol", { textDocument: { uri: uri("shop/shapes.py") } }));
  await timed("workspaceSymbol(Circle)", () => c.request("workspace/symbol", { query: "Circle" }));
  await timed("workspaceSymbol(apply) [no open pricing]", () => c.request("workspace/symbol", { query: "apply_disc" }));
  await timed("prepareCallHierarchy", async () => {
    const r = await c.request("textDocument/prepareCallHierarchy", at("shop/pricing.py", 3, "apply_discount"));
    const item = r.result?.[0];
    if (!item) return r;
    const inc = await c.request("callHierarchy/incomingCalls", { item });
    return { result: { item: item.name, incoming: inc.result?.map((x: any) => x.from.name) ?? inc.error } };
  });
  // diagnostics: push (open broken.py) and pull
  const push = c.onceMessage((m) => m.method === "textDocument/publishDiagnostics" && String(m.params.uri).endsWith("broken.py"));
  open("shop/broken.py");
  const t1 = performance.now();
  const pushed = await Promise.race([push, new Promise((r) => setTimeout(() => r(null), 8000))]);
  out.pushDiagnostics = { ms: Math.round(performance.now() - t1), res: short((pushed as any)?.params?.diagnostics?.map((d: any) => d.message)) };
  await timed("pullDiagnostics(broken)", () => c.request("textDocument/diagnostic", { textDocument: { uri: uri("shop/broken.py") } }));
  const rss = (await import("node:child_process")).execFileSync("ps", ["-o", "rss=", "-p", String(c.proc.pid)]).toString().trim();
  out.rssMB = Math.round(Number(rss) / 1024);
  await c.request("shutdown", undefined);
  c.notify("exit", undefined);
  console.log(JSON.stringify({ bin, ...out }, null, 1));
}
await run(process.argv[3] ?? "pyright");
