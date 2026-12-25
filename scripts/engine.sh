#!/usr/bin/env bash

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENGINE="$ROOT/src/search/engine"
CACHE="${XDG_CACHE_HOME:-$HOME/.cache}/meeting-finder/engine-toolchain"

usage() {
  printf 'Usage: %s build|check|test [blood test options]\n' "$0" >&2
  exit 1
}

# The locked toolchain installs apart from the global one, so its clang never reaches PATH.
engine_mise() {
  MISE_DATA_DIR="$CACHE" MISE_CONFIG_DIR="$CACHE/config" MISE_SYSTEM_CONFIG_DIR="$CACHE/config" \
    MISE_CEILING_PATHS="$ENGINE" \
    MISE_TRUSTED_CONFIG_PATHS="$ENGINE/toolchain" MISE_LOCKED=1 mise -C "$ENGINE/toolchain" "$@"
}

build() {
  BLOOD_CC="$WASI/bin/clang" BLOOD_WASM_LD="$WASI/bin/wasm-ld" "$BLOOD" build meetings.root \
    --emit cdylib --opt z --target wasm32-unknown-unknown -o "$OUT/meetings.wasm" >&2
  printf 'export const ENGINE_WASM_BASE64 =\n  "%s";\n' \
    "$(base64 <"$OUT/meetings.wasm" | tr -d '\n')" >"$OUT/wasm.generated.ts"
}

case "${1:-}" in build | check | test) ;; *) usage ;; esac

STAMP_FILE="$CACHE/toolchain.stamp"
LOCK_HASH="$(cksum "$ENGINE/toolchain/mise.toml" "$ENGINE/toolchain/mise.lock" | tr '\n' ' ')"
BLOOD=""
WASI=""
if [ -f "$STAMP_FILE" ]; then
  # shellcheck source=/dev/null
  . "$STAMP_FILE"
fi
if [ "${CACHED_LOCK_HASH:-}" != "$LOCK_HASH" ] || [ ! -x "${BLOOD:-}" ] || [ ! -x "${WASI:-}/bin/clang" ]; then
  engine_mise install --quiet
  BLOOD="$(engine_mise where github:anomalyco/blood)/blood"
  WASI="$(engine_mise where github:WebAssembly/wasi-sdk)"
  mkdir -p "$CACHE"
  printf 'CACHED_LOCK_HASH=%q\nBLOOD=%q\nWASI=%q\n' "$LOCK_HASH" "$BLOOD" "$WASI" >"$STAMP_FILE.$$"
  mv "$STAMP_FILE.$$" "$STAMP_FILE"
fi
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT

cd "$ENGINE/rules"
if [ ! -d ".blood/pkgs" ] || [ "package.lock" -nt ".blood/pkgs" ]; then
  "$BLOOD" pkg fetch
  touch ".blood/pkgs"
fi
case "$1" in
  build)
    build
    cp "$OUT/wasm.generated.ts" "$ENGINE/wasm.generated.ts"
    ;;
  check)
    "$BLOOD" check
    "$BLOOD" lint
    "$BLOOD" test --engine vm
    build
    cmp "$OUT/wasm.generated.ts" "$ENGINE/wasm.generated.ts" || {
      printf 'The committed engine does not match its sources. Run %s build.\n' "$0" >&2
      exit 1
    }
    ;;
  test) "$BLOOD" test --engine vm "${@:2}" ;;
esac
