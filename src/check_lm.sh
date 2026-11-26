#!/bin/bash
# Command-line check of the landmark-fit maths (js/22_lm_math.js) against SciPy and minc-toolkit.
# usage: ./check_lm.sh [options of check_lm.py]      e.g. ./check_lm.sh --seed 7
# Prints one PASS / FAIL line per check; the last line is "cli_lm: <n> checks, <f> failed".
cd "$(dirname "$0")"
. ./env.sh
export PATH="$DP_MINC_BIN:$PATH"
echo "+ $DP_PYTHON check_lm.py $*"
"$DP_PYTHON" check_lm.py "$@"
