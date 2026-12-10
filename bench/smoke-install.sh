#!/usr/bin/env bash
# Clean-machine smoke test: pack, then run the tarball through npx and bunx
# with an empty HOME and empty package caches. Nothing is published.
# Usage: bun run build && bash bench/smoke-install.sh   (RUNNERS="npx bunx" by default)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
(cd "$ROOT" && npm pack --ignore-scripts --pack-destination "$TMP" >/dev/null)
TGZ="$(ls "$TMP"/apyrkh-groot-*.tgz)"
LIST="$(tar -tzf "$TGZ")"
for f in shell-instructions.md; do
  grep -qx "package/skills/groot/$f" <<<"$LIST" || { echo "$f missing from the package"; exit 1; }
done
if grep -q "SKILL.md" <<<"$LIST"; then echo "SKILL.md is in the package"; exit 1; fi
for f in NOTICE tree-sitter-css.wasm tree-sitter-html.wasm tree-sitter-json.wasm; do
  grep -qx "package/grammars/$f" <<<"$LIST" || { echo "grammars/$f missing from the package"; exit 1; }
done
cp -R "$ROOT/test/fixtures/single" "$TMP/ws"
for runner in ${RUNNERS:-npx bunx}; do
  H="$TMP/home-$runner"; mkdir -p "$H"
  echo "== $runner (HOME=$H)"
  if [ "$runner" = npx ]; then CMD=(npx -y -p "$TGZ" groot); else CMD=(bunx --package "$TGZ" groot); fi
  (cd "$TMP/ws" && export HOME="$H" npm_config_cache="$H/.npm" BUN_INSTALL="$H/.bun" \
    BUN_INSTALL_CACHE_DIR="$H/.bun/cache" XDG_CACHE_HOME="$H/.cache"
    "${CMD[@]}" --version
    OUT="$("${CMD[@]}" def add)"
    [ -n "$OUT" ] || { echo "$runner: def add printed nothing"; exit 1; }
    echo "$OUT" | head -3)
done
