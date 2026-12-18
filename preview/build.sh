#!/bin/bash
# Usage: preview/build.sh OUTDIR
set -e; cd "$(dirname "$0")/.."; O=${1:-/tmp/preview}; mkdir -p $O
npx react-native bundle --platform web --dev ${DEV:-false} --minify false --config preview/metro.config.js --entry-file preview/index.js --bundle-output $O/app.js > $O/log.txt 2>&1 || { tail -30 $O/log.txt; exit 1; }
cp node_modules/sql.js/dist/sql-wasm.js node_modules/sql.js/dist/sql-wasm.wasm $O/; cp -r assets/fonts $O/
{ echo '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body,#root{height:100%;margin:0}#root{display:flex;flex-direction:column}'; for f in assets/fonts/*.ttf; do n=$(basename $f .ttf); echo "@font-face{font-family:'$n';src:url(fonts/$n.ttf)}"; done; echo '</style></head><body><div id="root"></div><script src="sql-wasm.js"></script><script>window.global=window;window.process={env:{NODE_ENV:"production"}};initSqlJs({locateFile:f=>f}).then(S=>{window.SQL=S;const s=document.createElement("script");s.src="app.js";document.body.appendChild(s)})</script></body></html>'; } > $O/index.html
