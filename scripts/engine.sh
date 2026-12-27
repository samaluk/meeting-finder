#!/usr/bin/env bash

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENGINE="$ROOT/src/search/engine"
CACHE="${XDG_CACHE_HOME:-$HOME/.cache}/meeting-finder/engine-toolchain"

usage() {
  printf 'Usage: %s build|site|native|install|check|test [blood test options]\n' "$0" >&2
  exit 1
}

# The locked toolchain installs apart from the global one, so its clang never reaches PATH.
engine_mise() {
  MISE_DATA_DIR="$CACHE" MISE_CONFIG_DIR="$CACHE/config" MISE_SYSTEM_CONFIG_DIR="$CACHE/config" \
    MISE_CEILING_PATHS="$ENGINE" \
    MISE_TRUSTED_CONFIG_PATHS="$ENGINE/toolchain" MISE_LOCKED=1 mise -C "$ENGINE/toolchain" "$@"
}

browser() (
  cd "$ROOT/browser/$1"
  # Blood 0.0.22 forces ThinLTO in release mode. Its output varies with object
  # filenames. Optimize each module for size and strip linker metadata separately.
  BLOOD_CC="$WASI/bin/clang" BLOOD_WASM_LD="$WASI/bin/wasm-ld" "$BLOOD" build "$1.root" \
    --dev --opt z --lto off --emit cdylib --target wasm32-unknown-unknown -o "$OUT/$1.raw.wasm" >&2
  "$WASI/bin/llvm-strip" --strip-all "$OUT/$1.raw.wasm" -o "$OUT/$1.wasm"
  printf 'export const %s_WASM_BASE64 =\n  "%s";\n' "$2" \
    "$(base64 <"$OUT/$1.wasm" | tr -d '\n')" >"$OUT/$1.generated.js"
)

browsers() {
  browser landing SITE
  browser editor EDITOR
}

native() (
  cd "$ROOT/native"
  if [[ -z "${BLOOD_CC:-}" ]] && ! clang --version >/dev/null 2>&1 && [[ "$(uname)" == Linux ]]; then
    host_clang="$(mise where conda:clang@23.1.7)/bin/clang"
    lld="$(mise where conda:lld@23.1.7)"
    export PATH="$lld/bin:$PATH"
    printf '#!/bin/sh\nexec "%s" --no-default-config --sysroot=/ "$@"\n' "$host_clang" >"$OUT/clang"
    chmod +x "$OUT/clang"
    export BLOOD_CC="$OUT/clang"
  fi
  "$BLOOD" build finder.main -o "$1"
)

case "${1:-}" in build | site | native | install | check | test) ;; *) usage ;; esac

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

python3 "$ROOT/scripts/assets.py"
cd "$ENGINE/rules"
if [ ! -d "$ROOT/.blood/pkgs" ] || [ "$ROOT/package.lock" -nt "$ROOT/.blood/pkgs" ]; then
  "$BLOOD" pkg fetch
  touch "$ROOT/.blood/pkgs"
fi
case "$1" in
  site)
    browsers
    cp "$OUT/landing.generated.js" "$ROOT/site/wasm.generated.js"
    cp "$OUT/editor.generated.js" "$ROOT/web/assets/editor.generated.js"
    python3 "$ROOT/scripts/assets.py"
    ;;
  build | native | install)
    mkdir -p "$ROOT/dist"
    native "$ROOT/dist/meeting-finder"
    if [[ "$1" == install ]]; then
      destination="${PREFIX:-$HOME/.local}/bin"
      mkdir -p "$destination"
      install -m 755 "$ROOT/dist/meeting-finder" "$destination/meeting-finder"
      printf 'Installed %s/meeting-finder\n' "$destination"
    fi
    ;;
  check)
    (cd "$ROOT/native" && "$BLOOD" check && "$BLOOD" lint)
    "$BLOOD" check
    "$BLOOD" lint
    "$BLOOD" test --engine vm
    native "$OUT/meeting-finder"
    python3 "$ROOT/test/native/parity.py" "$OUT/meeting-finder"
    python3 "$ROOT/test/native/http_contract.py" "$OUT/meeting-finder"
    python3 "$ROOT/test/native/gws_contract.py" "$OUT/meeting-finder"
    node "$ROOT/test/native/browser.mjs" "$OUT/meeting-finder"
    browsers
    cmp "$OUT/editor.generated.js" "$ROOT/web/assets/editor.generated.js" || {
      printf 'The editor is stale. Run %s site.\n' "$0" >&2
      exit 1
    }
    cmp "$OUT/landing.generated.js" "$ROOT/site/wasm.generated.js" || {
      printf 'The static demo is stale. Run %s site.\n' "$0" >&2
      exit 1
    }
    ;;
  test) "$BLOOD" test --engine vm "${@:2}" ;;
esac
