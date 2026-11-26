#!/bin/bash
# Screenshot a test state that needs real time (folders, browser storage, compression):
#   shot_live.sh <hash> <WxH> <out.png> [seconds]
# The page runs in a frame of shot_live.html, whose load event waits for /wait?ms=… (serve.py), so
# Chrome takes the screenshot after that many seconds of real time (no virtual time, which
# would stall the page's browser-storage work).
cd "$(dirname "$0")"
. ./env.sh
HASH="$1"; SIZE="${2:-1600,1000}"; OUT="$3"; SECS="${4:-20}"
WIN_OUT="$(dp_chrome_path dp_shot.png)"
PROFILE_WSL="$DP_TMP/dp_test_profile_live"
if ! curl -s -o /dev/null http://127.0.0.1:${DP_PORT:-8766}/test.html; then nohup python3 serve.py "${DP_PORT:-8766}" > serve.out 2>&1 & sleep 1; fi
rm -f "$DP_TMP/dp_shot.png"
rm -rf "$PROFILE_WSL"
URL="http://localhost:${DP_PORT:-8766}/shot_live.html?hash=${HASH}&ms=$((SECS * 1000))"
OFFL=(--host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1")
timeout $((SECS + 60)) "$DP_CHROME" --headless=new "${OFFL[@]}" \
  --user-data-dir="$(dp_chrome_path dp_test_profile_live)" --no-first-run --no-default-browser-check \
  --enable-unsafe-swiftshader --use-angle=swiftshader --hide-scrollbars --window-size="$SIZE" \
  --screenshot="$WIN_OUT" "$URL" > chrome_shot.out 2>&1
dp_stop_test_chromes
cp "$DP_TMP/dp_shot.png" "$OUT" && echo "saved $OUT"
