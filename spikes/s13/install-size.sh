#!/usr/bin/env bash
# S13 cost: install size and first-call time of tree-sitter (web-tree-sitter + 5 grammar wasm files)
# through a packed tarball, run with npx and bunx from an empty cache. Two variants:
#   deps    - the probe depends on web-tree-sitter and @vscode/tree-sitter-wasm (all 17 grammars)
#   vendor  - the probe depends on web-tree-sitter only and carries the 5 grammar wasm files itself
# The probe inits the runtime, loads TypeScript, TSX, JavaScript, Python and Java, parses one
# snippet each, and prints the times and its node_modules size as JSON.
# Usage: bash spikes/s13/install-size.sh > spikes/results/s13-install-<os>-<cpu>.json
set -euo pipefail
SPIKES="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
WTS="0.27.2"
VSW="0.3.1"
GRAMMARS="typescript tsx javascript python java"

cat >"$TMP/probe.mjs" <<'EOF'
#!/usr/bin/env node
import { lstatSync, readdirSync, realpathSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const t0 = performance.now();
const { Parser, Language } = await import("web-tree-sitter");
const tImport = performance.now();
const pkgDir = dirname(realpathSync(fileURLToPath(import.meta.url)));
const local = join(pkgDir, "grammars");
const wasmDir = existsSync(local)
  ? local
  : join(dirname(createRequire(join(pkgDir, "package.json")).resolve("@vscode/tree-sitter-wasm/package.json")), "wasm");
await Parser.init();
const tInit = performance.now();
const src = { typescript: "export function f(x: number): number { return x }", tsx: "export const A = () => <div/>", javascript: "export function f(x) { return x }", python: "def f(x):\n    return x\n", java: "class A { int f(int x) { return x; } }" };
const grammarMs = {};
for (const g of Object.keys(src)) {
  const a = performance.now();
  const p = new Parser();
  p.setLanguage(await Language.load(join(wasmDir, `tree-sitter-${g}.wasm`)));
  if (p.parse(src[g]).rootNode.hasError) throw new Error(`parse error in ${g}`);
  grammarMs[g] = +(performance.now() - a).toFixed(1);
}
const tEnd = performance.now();
function bytes(p) {
  const s = lstatSync(p);
  if (!s.isDirectory()) return s.size;
  let n = 0;
  for (const e of readdirSync(p)) n += bytes(join(p, e));
  return n;
}
const nm = dirname(pkgDir).endsWith("node_modules") ? dirname(pkgDir) : dirname(dirname(pkgDir));
const sizes = {};
for (const e of readdirSync(nm)) {
  if (e.startsWith(".")) continue;
  if (e.startsWith("@")) for (const s of readdirSync(join(nm, e))) sizes[`${e}/${s}`] = bytes(join(nm, e, s));
  else sizes[e] = bytes(join(nm, e));
}
console.log(JSON.stringify({ runtime: typeof Bun === "undefined" ? `node ${process.version}` : `bun ${Bun.version}`, importMs: +(tImport - t0).toFixed(1), initMs: +(tInit - tImport).toFixed(1), grammarMs, totalMs: +(tEnd - t0).toFixed(1), nodeModulesBytes: Object.values(sizes).reduce((a, b) => a + b, 0), sizes }));
EOF

pack() { # $1 = variant
  local d="$TMP/pkg-$1"
  mkdir -p "$d"
  cp "$TMP/probe.mjs" "$d/probe.mjs"
  local deps="\"web-tree-sitter\": \"$WTS\""
  local files='["probe.mjs"]'
  if [ "$1" = deps ]; then
    deps="$deps, \"@vscode/tree-sitter-wasm\": \"$VSW\""
  else
    mkdir -p "$d/grammars"
    for g in $GRAMMARS; do cp "$SPIKES/node_modules/@vscode/tree-sitter-wasm/wasm/tree-sitter-$g.wasm" "$d/grammars/"; done
    files='["probe.mjs", "grammars"]'
  fi
  cat >"$d/package.json" <<JSON
{ "name": "s13-probe-$1", "version": "0.0.0", "type": "module", "bin": { "s13-probe": "probe.mjs" }, "files": $files, "dependencies": { $deps } }
JSON
  (cd "$d" && npm pack --silent --pack-destination "$TMP" >/dev/null)
  echo "$TMP/s13-probe-$1-0.0.0.tgz"
}

ms() { node -e 'console.log(Date.now())'; }
run() { # $1 = runner, $2 = tarball, $3 = cache dir
  local start end out
  start=$(ms)
  if [ "$1" = npx ]; then
    out=$(cd "$TMP" && HOME="$3" npm_config_cache="$3/npm" npx -y --package "$2" s13-probe 2>/dev/null)
  else
    out=$(cd "$TMP" && HOME="$3" BUN_INSTALL_CACHE_DIR="$3/bun" bunx --package "$2" s13-probe 2>/dev/null)
  fi
  end=$(ms)
  echo "{\"wallMs\": $((end - start)), \"probe\": $out}"
}

(cd "$TMP" && npm pack --silent "web-tree-sitter@$WTS" "@vscode/tree-sitter-wasm@$VSW" >/dev/null)
wtsPacked=$(wc -c <"$TMP/web-tree-sitter-$WTS.tgz" | tr -d ' ')
vswPacked=$(wc -c <"$TMP/vscode-tree-sitter-wasm-$VSW.tgz" | tr -d ' ')
grammarBytes=0
for g in $GRAMMARS; do grammarBytes=$((grammarBytes + $(wc -c <"$SPIKES/node_modules/@vscode/tree-sitter-wasm/wasm/tree-sitter-$g.wasm"))); done
echo "{"
echo "\"versions\": {\"web-tree-sitter\": \"$WTS\", \"@vscode/tree-sitter-wasm\": \"$VSW\"},"
echo "\"registryTarballBytes\": {\"web-tree-sitter\": $wtsPacked, \"@vscode/tree-sitter-wasm\": $vswPacked},"
echo "\"fiveGrammarWasmBytes\": $grammarBytes,"
echo "\"runs\": ["
first=1
for v in deps vendor; do
  tgz=$(pack "$v")
  packed=$(wc -c <"$tgz" | tr -d ' ')
  for runner in npx bunx; do
    cache="$TMP/cache-$v-$runner"
    mkdir -p "$cache"
    cold=$(run "$runner" "$tgz" "$cache")
    warm=$(run "$runner" "$tgz" "$cache")
    [ $first = 1 ] || echo ","
    first=0
    echo "{\"variant\": \"$v\", \"runner\": \"$runner\", \"tarballBytes\": $packed, \"cold\": $cold, \"warm\": $warm}"
  done
done
echo "]"
echo "}"
