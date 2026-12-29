#!/bin/sh
# Runs every automatic test, several at the same time. From any folder:  sh tools/test_all.sh [name ...]   e.g.  sh tools/test_all.sh ui travel
# JOBS = how many at once (default 3). Needs python3, node and playwright with its chromium. The background removal test downloads its runtime from jsDelivr,
# unless ORT points to a copy (see tools/test_cutout.js).
cd "$(dirname "$0")/.." || exit 1
PORT=${PORT:-8766}; OUT=$(mktemp -d)
python3 -m http.server "$PORT" --bind 127.0.0.1 >/dev/null 2>&1 & SRV=$!
trap 'kill $SRV 2>/dev/null; rm -rf "$OUT"' EXIT
until curl -s -o /dev/null "http://127.0.0.1:$PORT/index.html"; do sleep .2; kill -0 $SRV || exit 1; done
[ $# -gt 0 ] || set -- ui suggest fixes closets men label orient geo travel cutout
export PORT OUT
printf '%s\n' "$@" | xargs -P "${JOBS:-3}" -I{} sh -c '
 case {} in travel|fixes) A=http://127.0.0.1:$PORT/;; *) A=http://127.0.0.1:$PORT/index.html;; esac
 if APP=$A timeout 300 node tools/test_{}.js >"$OUT/{}" 2>&1; then echo "ok    {} ($(grep -c "^ok" "$OUT/{}"))"; else echo "FAIL  {}"; touch "$OUT/failed"; grep -v "^ok" "$OUT/{}" | sed "s/^/      /"; fi'
[ ! -e "$OUT/failed" ]
