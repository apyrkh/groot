// S13 (code-map-spike): the map next to what groot 0.6 has, and cold starts of the existing servers.
// Throwaway. Needs `bun run build` (dist/cli.js). Works in APFS copies (cp -c) of the clones under
// spikes/.cache; never writes into the clones. Tokens: gpt-tokenizer o200k (a proxy, as in bench/).
//   bun spikes/s13-compare.ts outline <repo> <folder> [query...]   map vs outline per file vs lsp_workspace_symbol
//   bun spikes/s13-compare.ts cold <repo> <file> <runs> [env K=V...] time to the first `outline` answer
// Prints one JSON object; the caller saves it under spikes/results/.
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startClient } from "../bench/client.ts";
import { CACHE } from "./repos.ts";
import { isTest, listFiles, mapFolder, render, tokens } from "./s13/map.ts";

const [mode, repo, arg, ...rest] = process.argv.slice(2);
if (!mode || !repo || arg === undefined) throw new Error("usage: see the header");

function copyOf(id: string): { base: string; dir: string } {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "s13-")));
  const dir = join(base, id);
  execFileSync("cp", ["-c", "-R", realpathSync(join(CACHE, id)), dir]);
  return { base, dir };
}

async function outline(folder: string, queries: string[]) {
  const ws = copyOf(repo as string);
  try {
    const files = await mapFolder(ws.dir, folder);
    const map = render(files, 5000, `map of ${folder}`);
    const full = render(files, 1e9, `map of ${folder}`);
    const src = listFiles(ws.dir, folder).filter((f) => !isTest(f));
    const client = await startClient(ws.dir, "node");
    const t0 = performance.now();
    let outTokens = 0;
    let depth1Tokens = 0;
    let firstMs = 0;
    const failed: string[] = [];
    for (const f of src) {
      try {
        outTokens += tokens(await client.call("outline", { file: f }, 300_000));
        if (!firstMs) firstMs = performance.now() - t0;
        depth1Tokens += tokens(await client.call("outline", { file: f, depth: 1 }, 300_000));
      } catch (e) {
        failed.push(`${f}: ${(e as Error).message.slice(0, 80)}`);
      }
    }
    const outlineMs = performance.now() - t0;
    const ws_: Record<string, number> = {};
    for (const q of queries) {
      try {
        ws_[q] = tokens(await client.call("lsp_workspace_symbol", { query: q }, 300_000));
      } catch {
        ws_[q] = -1;
      }
    }
    client.close();
    return {
      repo,
      folder,
      sourceFiles: src.length,
      map: { level: map.level, tokens: map.tokens, fullTokens: full.tokens, calls: 1 },
      outline: { calls: src.length, tokens: outTokens, firstMs: Math.round(firstMs), totalMs: Math.round(outlineMs), failed: failed.length },
      outlineDepth1: { calls: src.length, tokens: depth1Tokens },
      workspaceSymbolTokens: ws_,
    };
  } finally {
    rmSync(ws.base, { recursive: true, force: true });
  }
}

async function cold(file: string, runs: number, env: Record<string, string>) {
  const out: { firstOutlineMs: number; tokens: number }[] = [];
  for (let i = 0; i < runs; i++) {
    const ws = copyOf(repo as string);
    try {
      const t0 = performance.now();
      const client = await startClient(ws.dir, "node", env);
      let text = "";
      // groot answers "warming up" while a server starts: ask again until a real answer.
      for (;;) {
        try {
          text = await client.call("outline", { file, depth: 1 }, 600_000);
          break;
        } catch (e) {
          if (!/warming up/.test((e as Error).message)) throw e;
          await Bun.sleep(250);
        }
      }
      out.push({ firstOutlineMs: Math.round(performance.now() - t0), tokens: tokens(text) });
      client.close();
      await Bun.sleep(1500);
    } finally {
      rmSync(ws.base, { recursive: true, force: true });
    }
  }
  return { repo, file, env: Object.keys(env), runs: out };
}

const result =
  mode === "outline"
    ? await outline(arg, rest)
    : await cold(arg, Number(rest[0] ?? 3), Object.fromEntries(rest.slice(1).map((kv) => kv.split("=") as [string, string])));
console.log(JSON.stringify(result));
process.exit(0);
