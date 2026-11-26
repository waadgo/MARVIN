#!/bin/bash
# Screenshot the test page in a UI state: shot.sh <view> <WxH> <out.png>
cd "$(dirname "$0")"
. ./env.sh
VIEW="$1"; SIZE="${2:-1600,1000}"; OUT="$3"
WIN_OUT="$(dp_chrome_path dp_shot.png)"
if ! curl -s -o /dev/null http://127.0.0.1:${DP_PORT:-8766}/test.html; then nohup python3 serve.py "${DP_PORT:-8766}" > serve.out 2>&1 & sleep 1; fi
rm -f "$DP_TMP/dp_shot.png"
# OFFLINE=1: every host except this PC fails to resolve, as with no internet
OFFL=()
[ -n "$OFFLINE" ] && OFFL=(--host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1")
timeout 120 "$DP_CHROME" --headless=new "${OFFL[@]}" \
  --user-data-dir="$(dp_chrome_path dp_test_profile_shot)" --no-first-run --no-default-browser-check \
  --enable-unsafe-swiftshader --use-angle=swiftshader --hide-scrollbars --window-size="$SIZE" \
  --virtual-time-budget=${VTB:-6000} --screenshot="$WIN_OUT" "${URL:-http://localhost:${DP_PORT:-8766}/test.html#${HASH:-ui=$VIEW}}" > chrome_shot.out 2>&1
dp_stop_test_chromes
cp "$DP_TMP/dp_shot.png" "$OUT" && echo "saved $OUT"
