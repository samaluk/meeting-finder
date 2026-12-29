#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
uv run --no-project --with wasmtime==51.0.0 python test/native/browser.py "$1"
if [ -z "${CHROMIUM:-}" ]; then
  uv run --no-project --with playwright==1.66.1 playwright install --only-shell chromium
fi
uv run --no-project --with playwright==1.66.1 python test/native/journeys.py "$1"
