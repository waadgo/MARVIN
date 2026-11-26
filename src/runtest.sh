#!/bin/bash
# Run the in-page tests in a headless Chrome (Windows Chrome from WSL, or Linux Chrome; see env.sh)
# with its own temporary profile.
# usage: runtest.sh <hash> [timeout_s]      e.g. runtest.sh basic 90
# The test server listens on 127.0.0.1 only (loopback, not reachable from the network), port
# DP_PORT (default 8766). MARVIN 1.0: a second checkout (git worktree) sets another DP_PORT, because a
# server already running on 8766 serves the other checkout's folder and would test its page.
HASH="$1"; TMO="${2:-90}"
cd "$(dirname "$0")"
. ./env.sh
: > test_log.txt
# FRESH=name starts from an empty browser profile (own IndexedDB) called dp_test_profile_<name>
if [ -n "$FRESH" ]; then
  rm -rf "$DP_TMP/dp_test_profile_$FRESH"
  PROFILE="$(dp_chrome_path "dp_test_profile_$FRESH")"
else
  PROFILE="$(dp_chrome_path dp_test_profile)"
fi
if ! curl -s -o /dev/null http://127.0.0.1:${DP_PORT:-8766}/test.html; then
  nohup python3 serve.py "${DP_PORT:-8766}" > serve.out 2>&1 &
  sleep 1
fi
PAGE="${PAGE:-test.html}"
UAFLAG=()
[ -n "$UA" ] && UAFLAG=(--user-agent="$UA")
# OFFLINE=1: every host except this PC fails to resolve, as with no internet
OFFL=()
[ -n "$OFFLINE" ] && OFFL=(--host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1")
"$DP_CHROME" --headless=new "${OFFL[@]}" --user-data-dir="$PROFILE" "${UAFLAG[@]}" \
  --no-first-run --no-default-browser-check --enable-unsafe-swiftshader --use-angle=swiftshader \
  --window-size="${SIZE:-1600,1000}" \
  "http://localhost:${DP_PORT:-8766}/$PAGE#$HASH" > chrome.out 2>&1 &
for i in $(seq 1 "$TMO"); do
  grep -q '^DONE' test_log.txt && break
  sleep 1
done
# stop only the Chrome processes that use the test profile
dp_stop_test_chromes
cat test_log.txt
