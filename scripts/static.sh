#!/bin/sh
set -eu
out=${1:-dist/site}
mkdir -p "$out/assets"
cp site/index.html site/site.css site/public/favicon.svg web/blood-web.LICENSE "$out/"
cp web/assets/blood-core.min.js web/assets/blood-host.min.js web/assets/bridge.js web/assets/wasm.generated.js "$out/assets/"
