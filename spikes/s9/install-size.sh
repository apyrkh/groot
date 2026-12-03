#!/usr/bin/env bash
# S9 Q2: install groot-mcp with and without a bundled TypeScript 7 (`typescript-7` alias)
# through npx and bunx with an empty HOME, then report the installed size and whether the
# native tsgo binary resolves from the alias. The package.json edit is made in a temp copy only.
# Usage: bun run build && bash spikes/s9/install-size.sh > spikes/results/s9-install-<os>.json
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
TS7="${TS7_VERSION:-7.0.2}"

cat >"$TMP/probe.mjs" <<'EOF'
#!/usr/bin/env node
// Runs from the installed package: measure its node_modules and resolve the native tsgo binary.
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const pkgDir = dirname(realpathSync(fileURLToPath(import.meta.url)));
const nm = dirname(pkgDir).endsWith("node_modules") ? dirname(pkgDir) : dirname(dirname(pkgDir));
function bytes(p) {
  const s = lstatSync(p);
  if (!s.isDirectory()) return s.size;
  let n = 0;
  for (const e of readdirSync(p)) n += bytes(join(p, e));
  return n;
}
const top = {};
for (const e of readdirSync(nm)) {
  if (e.startsWith(".")) continue;
  if (e.startsWith("@")) for (const s of readdirSync(join(nm, e))) top[`${e}/${s}`] = bytes(join(nm, e, s));
  else top[e] = bytes(join(nm, e));
}
const out = { node: process.version, platform: process.platform, arch: process.arch, nodeModulesBytes: Object.values(top).reduce((a, b) => a + b, 0) };
out.tsBytes = Object.fromEntries(Object.entries(top).filter(([k]) => /typescript/.test(k)));
const alias = join(pkgDir, "node_modules", "typescript-7", "package.json");
const aliasPkg = [alias, join(nm, "typescript-7", "package.json")].find(existsSync);
if (aliasPkg) {
  const plat = `@typescript/typescript-${process.platform}-${process.arch}`;
  try {
    const p = createRequire(aliasPkg).resolve(`${plat}/package.json`);
    const bin = join(dirname(p), "lib", process.platform === "win32" ? "tsc.exe" : "tsc");
    out.native = { found: existsSync(bin), version: execFileSync(bin, ["--version"], { encoding: "utf8" }).trim() };
  } catch (e) {
    out.native = { found: false, error: String(e).split("\n")[0] };
  }
}
console.log(JSON.stringify(out));
EOF

pack() { # $1 = variant (base | ts7)
  local d="$TMP/pkg-$1"
  mkdir -p "$d"
  cp -R "$ROOT/dist" "$ROOT/skills" "$ROOT/package.json" "$d/"
  cp "$TMP/probe.mjs" "$d/probe.mjs"
  node -e '
    const fs = require("fs"); const [file, variant, ts7] = process.argv.slice(1);
    const p = JSON.parse(fs.readFileSync(file, "utf8"));
    p.bin["s9-probe"] = "probe.mjs"; p.files.push("probe.mjs"); delete p.scripts.prepack;
    if (variant === "ts7") p.dependencies["typescript-7"] = `npm:typescript@${ts7}`;
    fs.writeFileSync(file, JSON.stringify(p, null, 2));
  ' "$d/package.json" "$1" "$TS7"
  (cd "$d" && npm pack --ignore-scripts --pack-destination "$TMP" >/dev/null 2>&1)
  mv "$TMP"/groot-mcp-*.tgz "$TMP/$1.tgz"
}
pack base
pack ts7

echo "{\"ts7\": \"$TS7\", \"runs\": ["
first=1
for variant in base ts7; do
  for runner in npx bunx; do
    H="$TMP/home-$variant-$runner"; mkdir -p "$H"
    if [ "$runner" = npx ]; then CMD=(npx -y -p "$TMP/$variant.tgz" s9-probe); else CMD=(bunx --package "$TMP/$variant.tgz" s9-probe); fi
    res="$(cd "$TMP" && HOME="$H" npm_config_cache="$H/.npm" BUN_INSTALL="$H/.bun" \
      BUN_INSTALL_CACHE_DIR="$H/.bun/cache" XDG_CACHE_HOME="$H/.cache" "${CMD[@]}" 2>/dev/null | tail -1)"
    [ $first = 1 ] || echo ","
    first=0
    echo "{\"variant\": \"$variant\", \"runner\": \"$runner\", \"result\": ${res:-null}}"
  done
done
echo "]}"
