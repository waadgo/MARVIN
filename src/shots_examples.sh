#!/bin/bash
# MARVIN 1.0: the five screenshots of the Examples tab (examples/ex1_newseg.jpg … ex5_versions.jpg), made again
# from the current page, so that every picture in the release comes from this recorded script.
#
# What it does, for each example:
#   1. shot_live.sh takes a 1600 × 1000 screenshot of test.html#ui44=<state> in headless Chrome. The states
#      are T.ui44 in tests_v44.js: they open the synthetic test volume testdata/ref.nii.gz from a made-up
#      folder (C:\Users\tester\Downloads\T1w_template in the page's own browser storage) and set up the
#      dialog the example shows. Synthetic data only; no participant data.
#   2. The Python step below cuts the example's box out of the screenshot and saves it as JPEG, quality 80
#      (the boxes and the quality of the v4.5 pictures, measured from them on 2026-11-16: the dialog in the
#      middle of the window for ex1, ex2, ex3 and ex5). ex4: in MARVIN 1.0 the Segmentation card with the
#      "Project folder not found" message is on the right, so its box is the top-right corner of the window,
#      960 × 580 (v4.5: the top-left corner, 960 × 500).
# The captions are in examples.py; build.py embeds the JPEGs in the page, so run build.py afterwards.
#
# Inputs:  test.html (python3 mktest.py), testdata/ref.nii.gz, env.sh (Chrome, DP_PYTHON with Pillow).
# Outputs: the full screenshots in testout/shots_examples/<state>.png (replaced on every run) and the five
#          examples/ex*.jpg (replaced: the old ones are in git).
# Never in parallel and never during a test run: shot_live.sh stops the other test Chromes.
# Example:
#   cd src && python3 mktest.py && DP_PORT=8767 ./shots_examples.sh && python3 build.py
cd "$(dirname "$0")" || exit 1
. ./env.sh
# Guard: the test server must serve THIS folder's MARVIN page. shot_live.sh uses port DP_PORT (default 8766);
# a server already running there for another checkout would serve that checkout's page (an older app) and
# the pictures would show it. So DP_PORT must be given, and a server already on it must serve a MARVIN page.
if [ -z "$DP_PORT" ]; then
  echo "shots_examples: set DP_PORT (the port of this checkout's test server), e.g. DP_PORT=8767 $0" >&2
  exit 1
fi
if curl -s -o /dev/null "http://127.0.0.1:$DP_PORT/test.html"; then
  # the page's <title> line follows the line "<title>"; grep -A1 prints both
  served_title="$(curl -s "http://127.0.0.1:$DP_PORT/test.html" | grep -A1 -m1 "<title>" | tr -d '\n')"
  case "$served_title" in
    *"MARVIN v"*) ;;
    *) echo "shots_examples: port $DP_PORT serves another page ($served_title); use another DP_PORT" >&2; exit 1 ;;
  esac
fi
export DP_PORT
FULL_DIR="testout/shots_examples"
mkdir -p "$FULL_DIR" examples

# take <state> <seconds>: one full 1600 × 1000 screenshot of test.html#ui44=<state>, after <seconds> of real
# time (the states write to browser storage, which needs real time, see shot_live.sh); stop when it failed.
take() {
  rm -f "$FULL_DIR/$1.png"
  ./shot_live.sh "ui44=$1" 1600,1000 "$FULL_DIR/$1.png" "$2" > /dev/null 2>&1
  if [ ! -s "$FULL_DIR/$1.png" ]; then echo "shots_examples: no screenshot for ui44=$1" >&2; exit 1; fi
  echo "took $FULL_DIR/$1.png"
}
take newseg 20
take fromfile 20
take continue 20
take missing 20
take versions 20

# Cut each example's box out of its screenshot. Box = (left, top, width, height) in screenshot pixels.
"$DP_PYTHON" - "$FULL_DIR" <<'PYTHON_END'
import sys
from PIL import Image

full_dir = sys.argv[1]
# (screenshot state, example file, box): the boxes of the v4.5 pictures; ex4 the top-right corner (see above)
CUTS = [
    ("newseg", "examples/ex1_newseg.jpg", (416, 226, 768, 548)),
    ("fromfile", "examples/ex2_fromfile.jpg", (416, 216, 768, 568)),
    ("continue", "examples/ex3_continue.jpg", (352, 310, 896, 380)),
    ("missing", "examples/ex4_missing.jpg", (640, 0, 960, 580)),
    ("versions", "examples/ex5_versions.jpg", (352, 107, 896, 786)),
]
for state, out_path, (left, top, width, height) in CUTS:
    full = Image.open(f"{full_dir}/{state}.png").convert("RGB")
    # the screenshot must be the size the boxes were measured on
    assert full.size == (1600, 1000), (state, full.size)
    # Image.crop takes (left, top, right, bottom); right and bottom are not included
    piece = full.crop((left, top, left + width, top + height))
    # quality 80, no metadata (Pillow writes only the JFIF header)
    piece.save(out_path, "JPEG", quality=80)
    print(f"wrote {out_path} {piece.size[0]}x{piece.size[1]}")
PYTHON_END
