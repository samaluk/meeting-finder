#!/bin/sh
set -eu
out=${1:-dist/site}
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/assets"
cp site/index.html site/site.css site/public/favicon.svg web/blood-web.LICENSE "$stage/"
cp web/assets/blood-core.min.js web/assets/blood-host.min.js web/assets/bridge.js web/assets/wasm.generated.js "$stage/assets/"

mkdir -p "$out"
if [ -n "$(find "$out" ! -type f ! -type d -print -quit)" ]; then
  echo "Use a static output directory without links or special files" >&2
  exit 1
fi
cp -R "$stage/." "$out/"
expected=$(cd "$stage" && find . -print | LC_ALL=C sort)
actual=$(cd "$out" && find . -print | LC_ALL=C sort)
if [ "$expected" != "$actual" ]; then
  echo "Unexpected files in static output. Use a clean directory." >&2
  exit 1
fi
