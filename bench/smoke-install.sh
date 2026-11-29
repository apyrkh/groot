#!/usr/bin/env bash
# Clean-machine smoke test: pack, then run the tarball through npx and bunx
# with an empty HOME and empty package caches. Nothing is published.
# Usage: bun run build && bash bench/smoke-install.sh   (RUNNERS="npx bunx" by default)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
(cd "$ROOT" && npm pack --ignore-scripts --pack-destination "$TMP" >/dev/null)
TGZ="$(ls "$TMP"/groot-mcp-*.tgz)"
LIST="$(tar -tzf "$TGZ")"
grep -qx "package/skills/groot/SKILL.md" <<<"$LIST" || { echo "SKILL.md missing from the package"; exit 1; }
cp -R "$ROOT/test/fixtures/single" "$TMP/ws"
for runner in ${RUNNERS:-npx bunx}; do
  H="$TMP/home-$runner"; mkdir -p "$H"
  echo "== $runner (HOME=$H)"
  if [ "$runner" = npx ]; then CMD=(npx -y -p "$TGZ" groot-mcp); else CMD=(bunx --package "$TGZ" groot-mcp); fi
  (cd "$TMP/ws" && HOME="$H" npm_config_cache="$H/.npm" BUN_INSTALL="$H/.bun" \
    BUN_INSTALL_CACHE_DIR="$H/.bun/cache" XDG_CACHE_HOME="$H/.cache" \
    node "$ROOT/bench/smoke-client.mjs" "${CMD[@]}")
done
